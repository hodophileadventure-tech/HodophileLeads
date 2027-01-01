// End-to-end API test against a running local server and its real database (Node 18+).
// It creates its own users, leads and tours, so it refuses to run against anything but localhost.
const assert = require('assert');
const base = process.env.SMOKE_BASE_URL || `http://localhost:${process.env.PORT || 5001}`;
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname)) {
  console.error('The smoke test only runs against localhost.');
  process.exit(1);
}

const stamp = Date.now();
const PASSWORD = `Smoke-${stamp}`;
let passed = 0;

const api = async (method, path, { cookie, body, headers } = {}) => {
  const response = await fetch(`${base}${path}`, {
    method,
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const buffer = Buffer.from(await response.arrayBuffer());
  let data = null;
  try { data = JSON.parse(buffer.toString()); } catch { /* not JSON */ }
  return { status: response.status, data, buffer, headers: response.headers };
};
const check = (name, condition, detail) => {
  assert.ok(condition, `${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
  passed += 1;
  console.log(`ok  ${name}`);
};
const expectStatus = (name, result, ...statuses) => check(name, statuses.includes(result.status), { status: result.status, data: result.data });

const login = async (email, password) => {
  const result = await api('POST', '/api/auth/login', { body: { email, password } });
  return { result, cookie: (result.headers.get('set-cookie') || '').split(';')[0] };
};

async function run() {
  expectStatus('server is healthy', await api('GET', '/health'), 200);

  // --- Login and accounts ---
  const adminLogin = await login('admin@hodophile.com', 'admin@123');
  expectStatus('admin can sign in', adminLogin.result, 200);
  check('session is an HttpOnly, SameSite cookie', /HttpOnly/i.test(adminLogin.result.headers.get('set-cookie')) && /SameSite=Strict/i.test(adminLogin.result.headers.get('set-cookie')));
  check('login does not hand the token to page scripts', !('token' in adminLogin.result.data));
  const admin = adminLogin.cookie;

  const newUser = (key, role) => ({ email: `smoke-${key}-${stamp}@example.com`, name: `Smoke ${key}`, password: PASSWORD, role });
  expectStatus('the public cannot create an account', await api('POST', '/api/auth/register', { body: newUser('x', 'admin') }), 401);
  const users = {};
  for (const [key, role] of [['a', 'agent'], ['b', 'agent'], ['m', 'manager']]) {
    const created = await api('POST', '/api/auth/register', { cookie: admin, body: newUser(key, role) });
    expectStatus(`admin creates ${role} ${key}`, created, 201);
    users[key] = { id: created.data.user.id, email: newUser(key).email, cookie: (await login(newUser(key).email, PASSWORD)).cookie };
  }
  const { a, b, m } = users;
  expectStatus('an agent cannot create accounts', await api('POST', '/api/auth/register', { cookie: a.cookie, body: newUser('y', 'agent') }), 403);

  // --- Lead creation and ownership ---
  const lead = await api('POST', '/api/leads', {
    cookie: a.cookie,
    body: { clientName: 'Smoke Customer', email: 'customer@example.com', phone: `+92300${String(stamp).slice(-7)}`, destination: 'Skardu', travelDates: { from: '2027-07-01', to: '2027-07-05' }, adults: 4, persons: 4, budget: 250000, source: 'direct' }
  });
  expectStatus('agent A creates a lead', lead, 201);
  const leadId = lead.data.id;
  const followUp = await api('POST', '/api/follow-ups', { cookie: a.cookie, body: { leadId, title: 'Call back', dueDate: '2027-06-01' } });
  expectStatus('agent A creates a follow-up', followUp, 201);
  expectStatus('agent A opens the lead', await api('GET', `/api/leads/${leadId}`, { cookie: a.cookie }), 200);
  expectStatus('admin opens the lead', await api('GET', `/api/leads/${leadId}`, { cookie: admin }), 200);

  // --- A dead lead has no pending follow-ups ---
  // AI reply helper. The writing itself needs a Claude key, so here only what works without one.
  const aPhone = `0300${String(stamp).slice(-7)}`;
  const aiChat = (await api('POST', '/api/ai/chats', { cookie: a.cookie, body: { phone: aPhone } })).data;
  check('an AI chat finds the lead by its number', (await api('GET', `/api/ai/chats/${aiChat.id}`, { cookie: a.cookie })).data.leadId === leadId);
  check('the same number opens the same AI chat', (await api('POST', '/api/ai/chats', { cookie: a.cookie, body: { phone: aPhone } })).data.id === aiChat.id);
  expectStatus("another agent cannot start an AI chat for this customer", await api('POST', '/api/ai/chats', { cookie: b.cookie, body: { phone: aPhone } }), 409);
  expectStatus("another agent cannot read the AI chat", await api('GET', `/api/ai/chats/${aiChat.id}`, { cookie: b.cookie }), 404);
  expectStatus('the AI is not used without a login', await api('GET', '/api/ai/chats'), 401);
  const sentChat = (await api('POST', `/api/ai/chats/${aiChat.id}/sent`, { cookie: a.cookie, body: { text: 'Salam' } })).data;
  check('a sent reply is kept in the AI chat', sentChat.messages.length === 1 && sentChat.messages[0].sender === 'staff' && sentChat.draft === null);
  expectStatus('an agent cannot change the checked information', await api('POST', '/api/ai/knowledge', { cookie: a.cookie, body: { title: 'x', details: 'y' } }), 403);
  const fact = await api('POST', '/api/ai/knowledge', { cookie: admin, body: { title: `Smoke ${stamp}`, category: 'package', details: 'Rs 45,000', expiresOn: '2020-01-01' } });
  expectStatus('an admin adds checked information', fact, 200);
  check('old information is marked as expired', (await api('GET', '/api/ai/knowledge', { cookie: a.cookie })).data.find((item) => item.id === fact.data.id).expired === true);
  expectStatus('an admin deletes checked information', await api('DELETE', `/api/ai/knowledge/${fact.data.id}`, { cookie: admin }), 200);
  expectStatus('an agent cannot see the AI settings', await api('GET', '/api/ai/settings', { cookie: a.cookie }), 403);
  const aiSettings = (await api('GET', '/api/ai/settings', { cookie: admin })).data;
  check('the AI settings never show the key', !JSON.stringify(aiSettings).includes('sk-') && typeof aiSettings.connected === 'boolean');
  expectStatus('an unknown AI model is refused', await api('PUT', '/api/ai/settings', { cookie: admin, body: { enabled: true, model: 'x', monthlyLimit: 5 } }), 400);
  expectStatus('an agent deletes their AI chat', await api('DELETE', `/api/ai/chats/${aiChat.id}`, { cookie: a.cookie }), 200);

  const dying = (await api('POST', '/api/leads', { cookie: a.cookie, body: { clientName: 'Smoke Dead', email: 'dead@example.com', phone: `+92311${String(stamp).slice(-7)}`, destination: 'Hunza', travelDates: { from: '2027-07-01', to: '2027-07-05' }, adults: 2, persons: 2, budget: 1000, source: 'direct' } })).data;
  const planned = [];
  for (const title of ['Call one', 'Call two', 'Call done']) planned.push((await api('POST', '/api/follow-ups', { cookie: a.cookie, body: { leadId: dying.id, title, dueDate: '2027-06-01' } })).data);
  await api('PATCH', `/api/follow-ups/${planned[2].id}/action-plan`, { cookie: a.cookie, body: { actionPlan: 'Called' } });
  await api('PATCH', `/api/follow-ups/${planned[2].id}/complete`, { cookie: a.cookie, body: {} });
  const followUpsOf = async (id) => (await api('GET', '/api/follow-ups', { cookie: a.cookie })).data.filter((item) => (item.lead_id || item.leadId) === id).map((item) => item.status).sort().join();
  const beforeDead = await followUpsOf(dying.id);
  expectStatus('a lead is moved to in progress', await api('PUT', `/api/leads/${dying.id}`, { cookie: a.cookie, body: { potential: false, status: 'contacted', temperature: 'warm', pipelineStage: 'availability_check' } }), 200);
  check('other status changes keep the follow-ups', await followUpsOf(dying.id) === beforeDead, beforeDead);
  expectStatus('a lead is marked as dead', await api('PUT', `/api/leads/${dying.id}`, { cookie: a.cookie, body: { potential: false, status: 'completed', temperature: 'dead', pipelineStage: 'completed' } }), 200);
  const afterDead = await followUpsOf(dying.id);
  check('its pending follow-ups are gone and finished ones stay', beforeDead === 'completed,upcoming,upcoming' && afterDead === 'canceled,canceled,completed', { beforeDead, afterDead });
  const record = (await api('GET', '/api/follow-ups', { cookie: admin })).data.filter((item) => item.lead_id === dying.id && item.status === 'canceled');
  check('the admin keeps a record of the removed follow-ups', record.map((item) => item.title).sort().join() === 'Call one,Call two' && record.every((item) => item.canceled_reason === 'Lead marked as dead' && item.canceled_by === dying.agentId && item.canceled_by_name && item.canceled_at && item.due_date), record);
  check('leads can no longer come in from Meta', (await api('POST', '/api/integrations/meta/webhook', { body: {} })).status === 404);
  check('follow-ups of other leads stay', await followUpsOf(leadId) === 'upcoming');
  expectStatus('the test lead is deleted again', await api('DELETE', `/api/leads/${dying.id}`, { cookie: a.cookie }), 200, 204);

  const listA = await api('GET', '/api/leads?limit=50', { cookie: a.cookie });
  const health = await api('GET', `/api/leads/${leadId}/health`, { cookie: a.cookie });
  const listed = listA.data.find((item) => item.id === leadId);
  check('the list carries what each lead card shows', listed.dataHealth.score === health.data.score && listed.dataHealth.color === health.data.health && 'availability' in listed, listed.dataHealth);

  const forbidden = [
    ['GET', `/api/leads/${leadId}`], ['PUT', `/api/leads/${leadId}`, { clientName: 'Stolen' }], ['DELETE', `/api/leads/${leadId}`],
    ['PATCH', `/api/leads/${leadId}/status`, { status: 'contacted' }], ['PATCH', `/api/leads/${leadId}/stage`, { stage: 'quoted' }],
    ['GET', `/api/leads/${leadId}/health`], ['GET', `/api/leads/${leadId}/attachments`], ['GET', `/api/availability/${leadId}`],
    ['GET', `/api/payments?leadId=${leadId}`], ['POST', '/api/payments', { leadId, amount: 1, method: 'cash' }],
    ['POST', '/api/follow-ups', { leadId, title: 'Not mine', dueDate: '2027-06-01' }],
    ['PUT', `/api/follow-ups/${followUp.data.id}`, { title: 'Not mine' }], ['DELETE', `/api/follow-ups/${followUp.data.id}`],
    ['POST', `/api/itineraries/${leadId}/generate-pdf`], ['GET', `/api/itineraries/private-links?leadId=${leadId}`]
  ];
  for (const [method, path, body] of forbidden) {
    expectStatus(`agent B is refused ${method} ${path.replace(/[0-9a-f-]{36}/g, ':id')}`, await api(method, path, { cookie: b.cookie, body }), 403);
  }
  const listB = await api('GET', '/api/leads?limit=50', { cookie: b.cookie });
  check('agent B does not see the lead in the list', listB.status === 200 && !JSON.stringify(listB.data).includes(leadId));
  expectStatus('admin edits the lead', await api('PUT', `/api/leads/${leadId}`, { cookie: admin, body: { agentRemarks: 'Checked' } }), 200);
  expectStatus('an unknown stage is refused, not an error', await api('PUT', `/api/leads/${leadId}`, { cookie: admin, body: { pipelineStage: 'new_label' } }), 400);
  const owner = await api('GET', `/api/leads/${leadId}`, { cookie: a.cookie });
  check('the lead still belongs to agent A after an admin edit', owner.status === 200 && owner.data.agentId === a.id);

  // --- Tabs: every number equals its list, and each lead is in one tab only ---
  const mixed = [
    { status: 'contacted' }, { status: 'contacted', potential: true }, { status: 'interested', temperature: 'dead' },
    { pipelineStage: 'quoted', cancel: true }, { status: 'spam', potential: true }, { status: 'completed' },
    { status: 'new', potential: true, temperature: 'dead' }, { status: 'new', pipelineStage: 'availability_check' }
  ];
  for (const [i, { cancel, ...changes }] of mixed.entries()) {
    const made = await api('POST', '/api/leads', { cookie: a.cookie, body: { clientName: `Tab lead ${i}`, phone: `+92322${String(stamp + i).slice(-7)}`, destination: 'Swat', persons: 2, source: 'direct' } });
    expectStatus(`tab lead ${i + 1} is set up`, await api('PUT', `/api/leads/${made.data.id}`, { cookie: a.cookie, body: changes }), 200);
    if (cancel) expectStatus('a quoted lead is cancelled', await api('PATCH', `/api/leads/${made.data.id}/cancel`, { cookie: a.cookie, body: { reason: 'Test' } }), 200);
  }
  for (const [who, cookie] of [['agent', a.cookie], ['admin', admin]]) {
    const counts = JSON.parse((await api('GET', '/api/leads?limit=1', { cookie })).headers.get('x-tab-counts'));
    let sum = 0;
    for (const tab of ['new', 'potential', 'in_progress', 'confirmed', 'dead', 'cancelled', 'spam', 'active']) {
      const total = Number((await api('GET', `/api/leads?limit=1&status=${tab}`, { cookie })).headers.get('x-total-count'));
      check(`${who}: the ${tab} number equals its list`, counts[tab] === total, { number: counts[tab], list: total });
      if (tab !== 'active') sum += total;
    }
    check(`${who}: the tabs add up to All`, sum === counts.all, { sum, all: counts.all });
    if (who === 'agent') check('mixed leads land in the right tabs', counts.potential === 2 && counts.dead === 2 && counts.cancelled === 1 && counts.spam === 1 && counts.in_progress === 2, counts);
  }

  // --- Rates, generator and prices ---
  const post = async (name, path, body, cookie = admin) => {
    const result = await api('POST', path, { cookie, body });
    expectStatus(name, result, 200, 201);
    return result.data;
  };
  const place = await post('admin adds a destination', '/api/itineraries/destinations', { name: `Skardu ${stamp}` });
  const rate = { destinationId: place.id, markupPercent: 10 };
  const hotelBody = { ...rate, serviceType: 'hotel', category: `3 star ${stamp}`, roomType: 'Double', cost: 10000 };
  const hotelRate = await post('admin adds a hotel rate', '/api/itineraries/rates', hotelBody);
  await post('admin adds a peak season rate', '/api/itineraries/rates', { ...hotelBody, cost: 20000, seasonStart: '2027-08-01', seasonEnd: '2027-08-31' });
  await post('admin adds a vehicle rate', '/api/itineraries/rates', { ...rate, serviceType: 'vehicle', vehicleType: `Coaster ${stamp}`, cost: 15000, capacity: 20 });
  await post('admin adds a jeep rate', '/api/itineraries/rates', { ...rate, serviceType: 'jeep', cost: 8000, capacity: 4 });
  expectStatus('a hotel rate without a category is refused', await api('POST', '/api/itineraries/rates', { cookie: admin, body: { serviceType: 'hotel', cost: 1 } }), 400);
  for (const [sequence, title, needsJeep] of [[1, 'Arrive in Skardu', false], [2, 'Deosai plains', true], [3, 'Return', false]]) {
    await post(`manager writes day ${sequence}`, '/api/itineraries/day-blocks', { destinationId: place.id, sequence, title, description: title, needsJeep, activities: ['Sightseeing'] }, m.cookie);
  }
  expectStatus('agents cannot read rates', await api('GET', '/api/itineraries/rates', { cookie: a.cookie }), 403);
  expectStatus('managers cannot change rates', await api('PUT', `/api/itineraries/rates/${hotelRate.id}`, { cookie: m.cookie, body: hotelBody }), 403);

  const trip = {
    departureCity: 'Lahore', startDate: '2027-07-01', days: 3, people: 4, rooms: 2, destinationIds: [place.id], travelMode: 'road',
    hotelCategory: hotelBody.category, roomType: 'Double', vehicleType: `Coaster ${stamp}`, discountPercent: 0
  };
  const preview = (changes, cookie = a.cookie) => api('POST', '/api/itineraries/generator/preview', { cookie, body: { ...trip, ...changes } });
  // hotel 2 rooms x 2 nights x 10,000 + vehicle 3 x 15,000 + jeep 8,000 = 93,000 cost, plus 10% = 102,300
  const quoteA = await preview({});
  check('price equals the hand calculation', quoteA.data?.costing?.subtotal === 102300 && quoteA.data.costing.perPerson === 25575, quoteA.data);
  check('agents never receive cost or markup', !/"cost"|markup|"lines"/i.test(JSON.stringify(quoteA.data)));
  check('admins see the cost', (await preview({}, admin)).data.costing.cost === 93000);
  check('peak season uses the peak rate', (await preview({ startDate: '2027-08-05' })).data.costing.subtotal === 146300);
  const costs = { hotels: { [place.id]: 8000 }, transportPerDay: 15000, fuelTotal: 15000, jeepPerDay: 12000, markupPercent: 20 };
  const typed = (await preview({ costs })).data.costing;
  check('an agent can price a trip with typed costs', typed.missing.length === 0 && typed.subtotal === Math.ceil(typed.cost * 1.2 / 4 - 1e-6) * 4 && typed.lines.some((l) => l.service === 'fuel' && l.cost === 15000), typed);
  check('typed costs never show a saved rate', typed.lines.every((l) => [8000, 15000, 12000].includes(l.unitCost)), typed.lines);
  check('a blank typed cost is asked for', (await preview({ costs: { ...costs, fuelTotal: null } })).data.costing.missing.join() === 'Fuel for the whole trip');
  const fun = (await preview({ costs: { ...costs, entertainmentTotal: 5000 } })).data.costing;
  check('entertainment is a cost of its own', fun.cost === typed.cost + 5000 && fun.lines.some((l) => l.service === 'entertainment' && l.cost === 5000), fun);
  expectStatus('a negative cost is refused', await preview({ costs: { ...costs, fuelTotal: -1 } }), 400);
  const short = await preview({ days: 2 });
  check('too few days is explained', short.status === 422 && /at least 3 days/.test(short.data.message), short.data);
  const nightsTrip = (await preview({ costs: { ...costs, hotels: {} }, stays: [{ destinationId: place.id, nights: 2, hotel: 'Smoke Hotel', roomPrice: 8000 }] })).data;
  check('nights and hotel per city make the days and the price', nightsTrip.days?.length === 3 && nightsTrip.days[0].hotel === 'Smoke Hotel' && nightsTrip.costing.lines.some((l) => l.service === 'hotel' && l.cost === 32000), nightsTrip);
  const rideTrip = (jeepRides) => preview({ costs: { ...costs, jeeps: 2 }, jeepRides, stays: [{ destinationId: place.id, nights: 3, hotel: '', roomPrice: 8000 }] });
  const ridden = (await rideTrip([{ destinationId: place.id, name: 'Deosai plains', price: 9000 }])).data;
  check('a chosen jeep ride is on its day and in the price', ridden.days?.some((d) => d.jeepRides?.[0]?.name === 'Deosai plains') && ridden.costing.lines.some((l) => l.service === 'jeep' && l.cost === 18000), ridden);
  const unridden = (await rideTrip([])).data;
  check('a jeep day nobody chose is left out', unridden.days?.every((d) => !d.needsJeep && d.title !== 'Deosai plains') && !unridden.costing.lines.some((l) => l.service === 'jeep'), unridden);
  expectStatus('0 nights in a city is refused', await preview({ costs, stays: [{ destinationId: place.id, nights: 0 }] }), 400);
  const islamabad = (await api('GET', '/api/itineraries/generator/options', { cookie: a.cookie })).data.destinations.find((d) => d.name === 'Islamabad');
  if (islamabad) {
    const withStay = (await preview({ departureCity: 'Islamabad', costs, stays: [{ destinationId: islamabad.id, nights: 1, hotel: '', roomPrice: 7000 }, { destinationId: place.id, nights: 1, hotel: '', roomPrice: 8000 }] })).data;
    check('an Islamabad stay adds its night and hotel price', withStay.days?.[0].stayPlace === 'Islamabad' && withStay.costing.lines.some((l) => l.service === 'hotel' && l.cost === 14000), withStay);
  }
  check('hotels come with their room prices', (await api('GET', '/api/itineraries/generator/options', { cookie: a.cookie })).data.hotels.every((h) => h.name && h.city && Array.isArray(h.prices)));
  check('a missing rate is named', (await preview({ travelMode: 'air' })).data.costing.missing.some((x) => /flight/.test(x)));

  // --- Travel days, dinner and payment accounts ---
  const hunza = await post('admin adds a second destination', '/api/itineraries/destinations', { name: `Hunza ${stamp}` });
  const travel = (dayType, title, destinationId, extra) => post(`manager writes a travel day (${title})`, '/api/itineraries/day-blocks', { dayType, title, destinationId, activities: [], ...extra }, m.cookie);
  await travel('start', 'Islamabad to Skardu', place.id, { city: 'Islamabad' });
  await travel('between', 'Skardu to Hunza', hunza.id, { fromDestinationId: place.id });
  await travel('return', 'Hunza to Islamabad', hunza.id, { city: 'Islamabad' });
  expectStatus('a travel day needs a departure city', await api('POST', '/api/itineraries/day-blocks', { cookie: m.cookie, body: { dayType: 'start', title: 'x', destinationId: place.id } }), 400);
  const route = (await preview({ departureCity: 'islamabad', days: 7, destinationIds: [place.id, hunza.id] })).data;
  check('travel days take their place on the route', route.days?.map((d) => d.title.replace(/ \d+$/, '')).join(' > ') === 'Islamabad to Skardu > Arrive in Skardu > Deosai plains > Return > Skardu to Hunza > Free day in Hunza > Hunza to Islamabad', route);
  check('a complete route has no warning', route.warnings?.length === 0, route.warnings);
  check('a missing travel day is pointed out', quoteA.data.warnings.length === 2, quoteA.data.warnings);
  check('group trips ask for a dinner rate', (await preview({ packageType: 'group' })).data.costing.missing.some((x) => /^dinner/.test(x)));
  await post('admin adds a dinner rate', '/api/itineraries/rates', { ...rate, serviceType: 'dinner', cost: 1000 });
  // 4 people x 2 nights x 1,000 = 8,000, plus 10% = 8,800
  check('dinner is priced when it is asked for', (await preview({ includeDinner: true })).data.costing.subtotal === 111100);
  check('private trips have no dinner by default', (await preview({})).data.costing.subtotal === 102300);
  const accounts = [{ bank: 'Test Bank', branch: 'Main', title: 'Test Title', number: 'TEST-0001' }];
  const accountsBefore = (await api('GET', '/api/itineraries/payment-accounts', { cookie: admin })).data;
  expectStatus('managers cannot see payment accounts here', await api('GET', '/api/itineraries/payment-accounts', { cookie: m.cookie }), 403);
  expectStatus('agents cannot change payment accounts', await api('PUT', '/api/itineraries/payment-accounts', { cookie: a.cookie, body: { accounts } }), 403);
  expectStatus('an account without a number is refused', await api('PUT', '/api/itineraries/payment-accounts', { cookie: admin, body: { accounts: [{ bank: 'x', title: 'y' }] } }), 400);
  expectStatus('admin saves the payment accounts', await api('PUT', '/api/itineraries/payment-accounts', { cookie: admin, body: { accounts } }), 200);

  expectStatus('admin sets a 5% discount limit', await api('PUT', `/api/admin/agents/${a.id}/discount-limit`, { cookie: admin, body: { discountLimit: 5, workPhone: '+92 300 0000000' } }), 200);
  expectStatus('an agent cannot pass the discount limit', await preview({ discountPercent: 6 }), 403);
  check('an allowed discount is applied', (await preview({ discountPercent: 5 })).data.costing.total === 97185);

  // --- Draft, approval, sending, history ---
  expectStatus('agent B cannot quote on that lead', await api('POST', '/api/itineraries/generator', { cookie: b.cookie, body: { ...trip, leadId } }), 403);
  const saved = await post('agent A saves a draft quotation', '/api/itineraries/generator', { ...trip, leadId }, a.cookie);
  const quote = `/api/quote-requests/${saved.id}`;
  expectStatus('agent B cannot open the quotation', await api('GET', quote, { cookie: b.cookie }), 403);
  expectStatus('an unapproved quotation cannot be sent', await api('POST', `${quote}/send`, { cookie: a.cookie, body: { channel: 'email' } }), 409);
  expectStatus('an unapproved quotation cannot be shared', await api('POST', '/api/itineraries/private-links', { cookie: a.cookie, body: { leadId, quoteRequestId: saved.id } }), 409);
  expectStatus('agents cannot approve', await api('POST', `${quote}/approve-quotation`, { cookie: a.cookie }), 403);
  check('a quotation gets a QHA number', /^QHA \d{4,}$/.test(saved.quotationNumber), saved.quotationNumber);
  const together = await Promise.all([1, 2, 3, 4, 5].map(() => api('POST', '/api/itineraries/generator', { cookie: a.cookie, body: { ...trip, leadId } })));
  check('quotations saved at the same moment get their own numbers', new Set([saved, ...together.map((r) => r.data)].map((q) => q.quotationNumber)).size === 6, together.map((r) => r.data));
  expectStatus('agent A changes the trip', await api('POST', '/api/itineraries/generator', { cookie: a.cookie, body: { ...trip, leadId, quoteRequestId: saved.id, rooms: 1, notes: 'One room' } }), 200);
  expectStatus('agent A asks for approval', await api('POST', `${quote}/send-for-approval`, { cookie: a.cookie, body: {} }), 200);
  expectStatus('admin approves', await api('POST', `${quote}/approve-quotation`, { cookie: admin }), 200);
  const versions = (await api('GET', `${quote}/versions`, { cookie: a.cookie })).data;
  check('history keeps both versions and who approved', versions.length === 2 && versions[0].status === 'approved' && versions[0].approved_by_name && versions[0].change_notes === 'One room' && versions[1].status === 'draft', versions.map((v) => [v.status, v.approved_by_name, v.change_notes]));

  await api('PUT', `/api/itineraries/rates/${hotelRate.id}`, { cookie: admin, body: { ...hotelBody, cost: 99999 } });
  const later = await api('GET', quote, { cookie: a.cookie });
  check('a rate change leaves saved quotations alone', later.data.documentData.subtotal === '80300', later.data.documentData?.subtotal);

  const pdf = await api('GET', `/api/itineraries/quotations/${saved.id}/pdf`, { cookie: a.cookie });
  check('the quotation PDF is made', pdf.status === 200 && pdf.buffer.subarray(0, 4).toString() === '%PDF');
  await api('PUT', '/api/itineraries/payment-accounts', { cookie: admin, body: { accounts: accountsBefore } });
  if (process.env.SMOKE_PDF) require('fs').writeFileSync(process.env.SMOKE_PDF, pdf.buffer);

  // --- Private trip link ---
  const link = await post('agent A creates a customer link', '/api/itineraries/private-links', { leadId, quoteRequestId: saved.id }, a.cookie);
  check('the link is /trip/<code>', new RegExp(`/trip/${link.code}$`).test(link.url) && link.code.length >= 40);
  const publicTrip = await api('GET', `/api/itineraries/private/${link.code}`);
  check('the customer sees the trip', publicTrip.status === 200 && publicTrip.data.days.length === 3 && publicTrip.data.total === 80300, publicTrip.data);
  check('the trip page is not indexed', /noindex/.test(publicTrip.headers.get('x-robots-tag')));
  check('the trip never shows cost, markup or contact details', !/cost|markup|leadId|customer@example/i.test(JSON.stringify(publicTrip.data)));
  expectStatus('the customer asks for a change', await api('POST', `/api/itineraries/private/${link.code}/respond`, { body: { response: 'change_requested', notes: 'Bigger room' } }), 200);
  const answered = await api('GET', `/api/leads/${leadId}`, { cookie: a.cookie });
  check('the answer is on the lead', /Change requested: Bigger room/.test(answered.data.remarks), answered.data.remarks);
  const alerts = await api('GET', '/api/notifications', { cookie: a.cookie });
  check('the agent is alerted', alerts.data.some((n) => n.type === 'itinerary_response'));
  expectStatus('staff disable the link', await api('POST', `/api/itineraries/private-links/${link.id}/disable`, { cookie: a.cookie }), 200);
  expectStatus('a disabled link stops working', await api('GET', `/api/itineraries/private/${link.code}`), 410);

  // --- Tours: approve, then publish ---
  const slug = `smoke-tour-${stamp}`;
  const tourBody = { title: 'Smoke tour', slug, durationDays: 1, destinationId: place.id, basePrice: 1000, markupPercent: 10, inclusions: ['Breakfast'] };
  const tour = await post('admin adds a tour', '/api/itineraries/tours', tourBody);
  const tourPath = `/api/itineraries/tours/${tour.id}`;
  expectStatus('a tour without a day plan cannot be approved', await api('POST', `${tourPath}/approve`, { cookie: admin }), 422);
  await post('admin writes the day', `${tourPath}/days`, { dayNumber: 1, title: 'Day one', hotelName: 'Secret supplier' });
  expectStatus('an unapproved tour cannot be published', await api('POST', `${tourPath}/publish`, { cookie: admin }), 409);
  expectStatus('managers cannot approve a tour', await api('POST', `${tourPath}/approve`, { cookie: m.cookie }), 403);
  expectStatus('admin approves the tour', await api('POST', `${tourPath}/approve`, { cookie: admin }), 200);
  expectStatus('the tour is published', await api('POST', `${tourPath}/publish`, { cookie: m.cookie }), 200);
  const live = await api('GET', `/api/itineraries/public/tours/${slug}`);
  check('the website gets the selling price', live.data?.price === 1100 && live.data.inclusions[0] === 'Breakfast', live.data);
  check('the website never gets cost, markup or supplier', !/markup|base_price|Secret/i.test(JSON.stringify(live.data)));
  await api('PUT', tourPath, { cookie: m.cookie, body: { ...tourBody, slug: `${slug}-new`, markupPercent: 90 } });
  check('unapproved edits stay off the website', (await api('GET', `/api/itineraries/public/tours/${slug}`)).data?.price === 1100);
  await api('POST', `${tourPath}/approve`, { cookie: admin });
  await api('POST', `${tourPath}/publish`, { cookie: admin });
  const moved = await api('GET', `/api/itineraries/public/tours/${slug}`);
  check('the old address redirects with a 301', moved.status === 301 && moved.headers.get('location').endsWith(`${slug}-new`));
  check('a manager cannot change markup', (await api('GET', `/api/itineraries/public/tours/${slug}-new`)).data.price === 1100);

  // --- Dashboard ---
  for (const path of ['/api/dashboard/stats', '/api/dashboard/pipeline', '/api/leads/counts', '/api/dashboard/analytics', `/api/dashboard/agent-quick-summary?agentId=${a.id}`, '/api/admin/agents/revenue-stats', '/api/admin/revenue-trends', '/api/admin/discount-limits']) {
    const result = await api('GET', path, { cookie: admin });
    expectStatus(`GET ${path.split('?')[0]}`, result, 200);
  }

  // --- Company assets ---
  const assets = '/api/admin/assets';
  for (const [who, cookie] of [['an agent', a.cookie], ['a manager', m.cookie]]) expectStatus(`${who} cannot see the assets`, await api('GET', assets, { cookie }), 403);
  const asset = (body, id = '', action = '', method = 'POST', cookie = admin) => api(method, `${assets}${id && `/${id}`}${action && `/${action}`}`, { cookie, body });
  expectStatus('an agent cannot add an asset', await asset({ name: 'X', assetType: 'Laptop' }, '', '', 'POST', a.cookie), 403);
  expectStatus('an asset needs a name', await asset({ assetType: 'Laptop' }), 400);
  expectStatus('a purchase date in the future is refused', await asset({ name: 'X', assetType: 'Laptop', purchaseDate: '2999-01-01' }), 400);
  const laptops = await Promise.all([1, 2, 3].map((n) => asset({ name: `Laptop ${n}`, assetType: 'Laptop', price: '', purchaseDate: '2026-01-31', assetNumber: 'HA-1' })));
  check('each asset gets its own random number', laptops.every((r) => r.status === 201 && /^HA-\d{5}$/.test(r.data.assetNumber)) && new Set(laptops.map((r) => r.data.assetNumber)).size === 3, laptops.map((r) => r.data));
  const laptop = laptops[0].data;
  check('its dates stay on the same day', laptop.purchaseDate === '2026-01-31' && laptop.price === null, laptop);
  const holder = (await api('POST', '/api/auth/register', { cookie: admin, body: newUser('holder', 'agent') })).data.user;
  const give = (employeeId, date = '2026-02-01') => asset({ employeeId, date, condition: 'new', note: 'With charger' }, laptop.id, 'give');
  const both = await Promise.all([give(holder.id), give(b.id)]);
  check('two people cannot get the same asset', both.map((r) => r.status).sort().join() === '200,409', both.map((r) => r.data));
  if (both[1].status === 200) { await asset({ date: '2026-02-01', condition: 'new', status: 'available' }, laptop.id, 'take-back'); expectStatus('the asset goes to the holder', await give(holder.id), 200); }
  expectStatus('an asset someone has cannot change status', await asset({ status: 'repair' }, laptop.id, 'status', 'PUT'), 409);
  for (const path of ['users', 'agents']) {
    const refused = await api('DELETE', `/api/admin/${path}/${holder.id}`, { cookie: admin });
    check(`a person with an asset cannot be deleted (${path})`, refused.status === 409 && refused.data.message.includes(laptop.assetNumber), refused.data);
  }
  expectStatus('a return before the hand-over is refused', await asset({ date: '2026-01-31', condition: 'fair', status: 'available' }, laptop.id, 'take-back'), 400);
  expectStatus('the asset comes back for repair', await asset({ date: '2026-02-10', condition: 'fair', status: 'repair', note: 'Screen' }, laptop.id, 'take-back'), 200);
  expectStatus('an asset in repair cannot be given', await give(b.id, '2026-02-11'), 409);
  expectStatus('an asset is repaired', await asset({ status: 'available' }, laptop.id, 'status', 'PUT'), 200);
  expectStatus('an asset is edited', await asset({ name: 'Laptop one', assetType: 'Laptop', condition: 'good', purchaseDate: '2026-01-31' }, laptop.id, '', 'PUT'), 200);
  expectStatus('the empty-handed person can be deleted', await api('DELETE', `/api/admin/users/${holder.id}`, { cookie: admin }), 200);
  expectStatus('it goes to the next person', await give(b.id, '2026-02-11'), 200);
  expectStatus('and is lost', await asset({ date: '2026-02-12', status: 'lost' }, laptop.id, 'take-back'), 200);
  expectStatus('assets cannot be deleted', await api('DELETE', `${assets}/${laptop.id}`, { cookie: admin }), 404);
  expectStatus('an unknown asset is refused', await asset({ status: 'lost' }, 'nope', 'status', 'PUT'), 404);
  const kept = (await api('GET', assets, { cookie: admin })).data;
  const past = kept.handovers.filter((h) => h.assetId === laptop.id);
  const gone = past.find((h) => h.employeeName === 'Smoke holder' && h.closedAs === 'repair');
  check('the record keeps the name of someone who left', gone && gone.employeeId === null && gone.givenOn === '2026-02-01' && gone.closedOn === '2026-02-10' && gone.closedCondition === 'fair' && gone.givenByName && gone.closedByName, past);
  check('the lost asset is shown as lost', past[0].closedAs === 'lost' && past[0].closedCondition === null && kept.assets.find((x) => x.id === laptop.id).status === 'lost', past[0]);

  // --- Employees fill in what they have ---
  const mine = '/api/admin/my-assets';
  const claimBody = { name: 'Company phone', assetType: 'Mobile phone', serialNumber: 'IMEI 1', condition: 'good', date: '2026-03-01', note: 'With SIM' };
  expectStatus('my assets need a login', await api('GET', mine), 401);
  expectStatus('an entry needs a name', await api('POST', mine, { cookie: a.cookie, body: { ...claimBody, name: '' } }), 400);
  const claims = [];
  for (const n of [1, 2, 3]) claims.push(await post(`agent A fills in item ${n}`, mine, { ...claimBody, name: `Company phone ${n}`, employeeId: b.id }, a.cookie));
  expectStatus('agent B cannot remove agent A\'s entry', await api('DELETE', `${mine}/${claims[2].id}`, { cookie: b.cookie }), 404);
  expectStatus('agent A removes one', await api('DELETE', `${mine}/${claims[2].id}`, { cookie: a.cookie }), 200);
  const waiting = (await api('GET', assets, { cookie: admin })).data;
  check('the admin sees what is waiting and it is not in the list yet', waiting.claims.filter((c) => c.employeeId === a.id).length === 2 && !waiting.assets.some((x) => /^Company phone/.test(x.name) && waiting.handovers.some((h) => h.assetId === x.id && h.employeeId === a.id)), waiting.claims);
  check('the admin is told', (await api('GET', '/api/notifications', { cookie: admin })).data.some((n) => n.type === 'asset_claim' && n.message.includes('Company phone 1')));
  const decide = (n, action, cookie = admin, body = {}) => api('POST', `/api/admin/asset-claims/${claims[n].id}/${action}`, { cookie, body });
  expectStatus('employees cannot approve their own entry', await decide(0, 'approve', a.cookie), 403);
  const approvals = await Promise.all([decide(0, 'approve'), decide(0, 'approve')]);
  check('an entry is approved only once', approvals.map((r) => r.status).sort().join() === '200,409', approvals.map((r) => r.data));
  expectStatus('a rejection needs a reason', await decide(1, 'reject'), 400);
  expectStatus('the admin rejects one', await decide(1, 'reject', admin, { answer: 'Your own phone' }), 200);
  expectStatus('an approved entry cannot be removed', await api('DELETE', `${mine}/${claims[0].id}`, { cookie: a.cookie }), 404);
  const own = (await api('GET', mine, { cookie: a.cookie })).data;
  check('agent A sees the numbered asset and the reason', own.handovers.length === 1 && /^HA-\d{5}$/.test(own.handovers[0].assetNumber) && own.handovers[0].givenOn === '2026-03-01' && own.claims.length === 1 && own.claims[0].answer === 'Your own phone', own);
  check('employees never see price or admin notes', !/price|notes/i.test(JSON.stringify(own)));
  check('agent B sees none of it', !JSON.stringify((await api('GET', mine, { cookie: b.cookie })).data).includes('Company phone'));

  // --- The company's books ---
  {
    const books = '/api/admin/accounts';
    for (const [path, method, body] of [['', 'GET'], ['/statements?from=2026-01-01&to=2026-01-31', 'GET'], ['/download?from=2026-01-01&to=2026-01-31&format=pdf', 'GET'], ['/salaries?month=2026-01', 'GET'], [`/bookings/${leadId}`, 'GET'], ['/setup', 'PUT', {}], ['/entries', 'POST', {}]]) {
      expectStatus(`the accounts need a login (${method} ${path.split('?')[0] || '/'})`, await api(method, books + path, { body }), 401);
      expectStatus('and are for admins only', await api(method, books + path, { cookie: m.cookie, body }), 403);
  }
  const before = (await api('GET', books, { cookie: admin })).data.setup;
  const cashSetup = { startDate: '2026-01-01', methods: { cash: 0, bank_transfer: 1, card: 1 }, accounts: before ? before.accounts : [{ name: 'Cash', opening: 1000 }, { name: 'Bank', opening: 5000 }] };
  if (!before) expectStatus('no statements before the setup', await api('GET', `${books}/statements?from=2026-01-01&to=2026-01-31`, { cookie: admin }), 409);
  expectStatus('two accounts cannot share a name', await api('PUT', `${books}/setup`, { cookie: admin, body: { ...cashSetup, accounts: [{ name: 'Cash' }, { name: 'cash' }] } }), 400);
  expectStatus('the admin sets up the books', await api('PUT', `${books}/setup`, { cookie: admin, body: cashSetup }), 200);
  const [cashBox, bank] = (await api('GET', books, { cookie: admin })).data.setup.accounts;
  const enter = (body, cookie = admin) => api('POST', `${books}/entries`, { cookie, body: { date: '2026-01-15', accountId: bank.id, ...body } });
  const january = async () => (await api('GET', `${books}/statements?from=2026-01-01&to=2026-01-31`, { cookie: admin })).data;
  const line = (rows, label) => (rows.find((row) => row.type !== 'heading' && row.label === label) || { amount: 0 }).amount;
  const first = await january();
  const rent = await enter({ kind: 'expense', category: 'Rent', amount: 100.5 });
  expectStatus('rent is recorded', rent, 201);
  expectStatus('money moves between accounts', await enter({ kind: 'transfer', amount: 200, toAccountId: cashBox.id }), 201);
  expectStatus('a loan is received', await enter({ kind: 'loan_in', amount: 1000 }), 201);
  for (const [name, body] of [
    ['an expense without a category', { kind: 'expense', amount: 1 }], ['a zero amount', { kind: 'owner_in', amount: 0 }], ['a date before the start', { kind: 'owner_in', amount: 1, date: '2025-12-31' }],
    ['a date in the future', { kind: 'owner_in', amount: 1, date: '2099-01-01' }], ['a transfer to the same account', { kind: 'transfer', amount: 1, toAccountId: bank.id }], ['a refund without a booking', { kind: 'refund', amount: 1 }],
    ['equipment that is not on the list', { kind: 'asset_purchase', amount: 1 }], ['an unknown kind', { kind: 'gift', amount: 1 }], ['a missing account', { kind: 'owner_in', amount: 1, accountId: '' }]
  ]) expectStatus(`${name} is refused`, await enter(body), 400);
  const second = await january();
  const changed = (part, label) => Math.round((line(second[part], label) - line(first[part], label)) * 100) / 100;
  check('rent lowers the profit and a loan does not', changed('income', 'Rent') === 100.5 && changed('income', 'Total operating expenses') === 100.5, second.income);
  check('the bank and cash balances follow', changed('balance', bank.name) === 699.5 && changed('balance', cashBox.name) === 200 && changed('balance', 'Loans payable') === 1000, second.balance);
  check('the balance sheet balances', line(second.balance, 'Total assets') === line(second.balance, "Total liabilities and owner's equity"), second.balance);
  check('the cash flow ends at the same money', line(second.cash, 'Closing cash and bank balance') === Math.round((line(second.balance, bank.name) + line(second.balance, cashBox.name)) * 100) / 100, second.cash);
  expectStatus('a period before the books is refused', await api('GET', `${books}/statements?from=2025-01-01&to=2025-01-31`, { cookie: admin }), 400);
  expectStatus('an account with entries cannot be removed', await api('PUT', `${books}/setup`, { cookie: admin, body: { ...cashSetup, methods: { cash: 0, bank_transfer: 0, card: 0 }, accounts: [cashBox] } }), 409);
  expectStatus('the start cannot move past an entry', await api('PUT', `${books}/setup`, { cookie: admin, body: { ...cashSetup, startDate: '2026-02-01', accounts: [cashBox, bank] } }), 409);
  const tEntry = (lines, extra = {}) => enter({ kind: 'journal', note: 'Smoke T entry', lines, ...extra });
  const debit = (account, amount, party) => ({ side: 'debit', account, amount, party }); const credit = (account, amount, party) => ({ ...debit(account, amount, party), side: 'credit' });
  const ledgerOf = async (book, key) => (await api('GET', `${books}/books?book=${book}&key=${encodeURIComponent(key)}&from=2026-01-01&to=2026-01-31`, { cookie: admin })).data;
  const saved = await tEntry([debit('expense:Repairs', 70.25), debit('owed_to_me', 30, 'Smoke Ali'), credit(`cash:${bank.id}`, 60), credit('supplier', 40.25, 'Smoke Movers')]);
  expectStatus('a T entry with four lines is saved', saved, 201);
  const third = await january();
  check('one T entry fills the statements', line(third.income, 'Repairs') - line(second.income, 'Repairs') === 70.25 && line(third.balance, bank.name) - line(second.balance, bank.name) === -60 && line(third.balance, 'Total assets') === line(third.balance, "Total liabilities and owner's equity"), third.balance);
  check('the cash book follows the T entry', Math.abs(line(third.money, 'Net receipts (payments)') - line(second.money, 'Net receipts (payments)') + 60) < 0.005, third.money);
  check('and the ledger of each name', JSON.stringify((await ledgerOf('vendor', 'smoke movers')).rows).includes('40.25') && JSON.stringify((await ledgerOf('person', 'smoke ali')).rows).includes('Smoke T entry'), null);
  const slip = await api('GET', `${books}/entries/${saved.data.id}/voucher`, { cookie: admin });
  const page = await api('GET', `${books}/entries/${saved.data.id}/voucher?view=1`, { cookie: admin });
  check('and can be looked at', page.data.heading === 'Journal Entry' && page.data.lines.length === 4 && page.data.rows.some(([label]) => label === 'In words'), page.data);
  const names = await api('GET', '/api/payments/accounts', { cookie: a.cookie });
  check('agents see the names of the accounts, not the money', names.data.some((x) => x.name === bank.name) && names.data.every((x) => Object.keys(x).sort().join() === 'id,name'), names.data);
  expectStatus('the account names need a login', await api('GET', '/api/payments/accounts'), 401);
  expectStatus('receipts are for admins only', await api('GET', `${books}/receipts/${leadId}/voucher`, { cookie: a.cookie }), 403);
  expectStatus('an unknown receipt is refused', await api('GET', `${books}/receipts/${leadId}/voucher`, { cookie: admin }), 404);
  check('its voucher prints', slip.status === 200 && slip.buffer.subarray(0, 4).toString() === '%PDF', slip.status);
  for (const [name, lines, extra] of [['that does not balance', [debit('expense:Rent', 5), credit('capital', 6)]], ['with one side', [debit('expense:Rent', 5)]], ['on an unknown account', [debit('sales', 5), credit('capital', 5)]],
    ['without a name', [debit('loans', 5), credit('capital', 5)]], ['with one account on both sides', [debit('capital', 5), credit('capital', 5)]], ['without a narration', [debit('expense:Rent', 5), credit('capital', 5)], { note: '' }]]) {
    expectStatus(`a T entry ${name} is refused`, await tEntry(lines, extra), 400);
  }
  expectStatus('the T entry is cancelled', await api('POST', `${books}/entries/${saved.data.id}/cancel`, { cookie: admin, body: {} }), 200);
  const oneDay = (await api('GET', `${books}/statements?from=2026-01-15&to=2026-01-15`, { cookie: admin })).data;
  check('a daily sheet lists the money of that day', oneDay.from === '2026-01-15' && oneDay.to === '2026-01-15' && oneDay.money.some((row) => row.label.startsWith('Rent') && row.amount === 100.5), oneDay.money);
  check('the money list agrees with the cash flow', line(second.money, 'Net receipts (payments)') === line(second.cash, 'Net increase in cash') + line(second.cash, 'Net decrease in cash'), second.money);
  expectStatus('a lead that is not confirmed has no booking sheet', await api('GET', `${books}/bookings/${leadId}`, { cookie: admin }), 404);
  expectStatus('a wrong booking number is refused', await api('GET', `${books}/bookings/x`, { cookie: admin }), 404);
  const cancels = await Promise.all([1, 2].map(() => api('POST', `${books}/entries/${rent.data.id}/cancel`, { cookie: admin, body: {} })));
  check('an entry is cancelled only once', cancels.map((r) => r.status).sort().join() === '200,404', cancels.map((r) => r.data));
  check('a cancelled entry stays on record but is not counted', line((await january()).income, 'Rent') === line(first.income, 'Rent')
    && (await api('GET', books, { cookie: admin })).data.entries.some((x) => x.id === rent.data.id && x.cancelledAt && x.cancelledByName));
  const extra = await enter({ kind: 'expense', category: 'Rent', amount: 40 });
  const title = (body, cookie = admin) => api('PUT', `${books}/entries/${extra.data.id}/title`, { cookie, body });
  const remove = (cookie = admin) => api('DELETE', `${books}/entries/${extra.data.id}`, { cookie });
  const find = async () => (await api('GET', books, { cookie: admin })).data.entries.find((x) => x.id === extra.data.id);
  expectStatus('only admins change a heading', await title({ title: 'x' }, m.cookie), 403);
  expectStatus('only admins delete a voucher', await remove(m.cookie), 403);
  expectStatus('a heading is changed', await title({ title: 'Social Media Advertisement' }), 200);
  check('and shown', (await find()).heading === 'Office Expense - Social Media Advertisement');
  expectStatus('a heading is emptied', await title({ title: '' }), 200);
  check('and is named by itself again', (await find()).heading === 'Office Expense - Rent');
  expectStatus('a voucher is deleted', await remove(), 200);
  check('a deleted voucher is gone and not counted', !(await find()) && line((await january()).income, 'Rent') === line(first.income, 'Rent'));
  expectStatus('a deleted voucher cannot be opened', await api('GET', `${books}/entries/${extra.data.id}/voucher`, { cookie: admin }), 404);
  expectStatus('nor deleted again', await remove(), 404);
  for (const [format, magic] of [['pdf', '%PDF'], ['xlsx', 'PK']]) {
    const file = await api('GET', `${books}/download?from=2026-01-01&to=2026-01-31&format=${format}`, { cookie: admin });
    check(`the statements download as ${format}`, file.status === 200 && file.buffer.subarray(0, magic.length).toString() === magic, file.status);
  }
  expectStatus('salary slips are offered', await api('GET', `${books}/salaries?month=2026-01`, { cookie: admin }), 200);
  const umrah = await enter({ kind: 'supplier_payment', category: 'Umrah', party: 'Smoke Umrah', amount: 5 });
  check('a vendor payment for Umrah has its heading', (await api('GET', books, { cookie: admin })).data.entries.find((x) => x.id === umrah.data.id)?.heading === 'Vendor Payment for Umrah - Smoke Umrah');
  expectStatus('an unknown vendor service is refused', await enter({ kind: 'supplier_payment', category: 'Gifts', amount: 5 }), 400);
  expectStatus('a lead that is not a booking is refused', await enter({ kind: 'supplier_payment', amount: 5, leadId }), 404);

  }

  // --- Sessions, lockout and public form limits ---
  const second = (await login(a.email, PASSWORD)).cookie;
  const changed = await api('POST', '/api/auth/change-password', { cookie: a.cookie, body: { currentPassword: PASSWORD, newPassword: `${PASSWORD}-2` } });
  expectStatus('agent A changes the password', changed, 200);
  expectStatus('other devices are signed out', await api('GET', '/api/leads', { cookie: second }), 401);
  expectStatus('this device stays signed in', await api('GET', '/api/leads', { cookie: changed.headers.get('set-cookie').split(';')[0] }), 200);

  for (let i = 0; i < 5; i += 1) expectStatus(`wrong password ${i + 1}`, (await login(b.email, 'wrong')).result, 401);
  expectStatus('the 6th attempt is locked, even with the right password', (await login(b.email, PASSWORD)).result, 429);

  const enquiry = (i, extra = {}) => api('POST', '/api/leads/public-enquiry', { headers: { 'X-Real-IP': `10.1.${stamp % 250}.7` }, body: { name: 'Web Visitor', phone: `+92311${String(stamp + i).slice(-7)}`, ...extra } });
  expectStatus('an enquiry without a name is refused', await enquiry(0, { name: '' }), 400);
  expectStatus('a bot that fills the hidden field is refused', await enquiry(0, { website: 'x' }), 400);
  for (let i = 1; i <= 3; i += 1) expectStatus(`public enquiry ${i}`, await enquiry(i), 200, 201);
  expectStatus('the 6th form in 10 minutes is refused', await enquiry(4), 429);
  expectStatus('uploads need a login', await api('GET', '/uploads/payment-proofs/x.png'), 401);
}

run()
  .then(() => console.log(`\nSmoke test passed (${passed} checks).`))
  .catch((error) => {
    console.error(`\nSmoke test failed after ${passed} checks: ${error.message}`);
    process.exitCode = 1;
  });
