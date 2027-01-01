/** The user guide. Names in the text are the names on the screen, so change them here when a button is renamed. */
export interface GuideTopic {
  id: string;
  title: string;
  /** The menu item this topic is about. The guide links to it for people who have it in their menu. */
  menu?: string;
  steps: string[];
  notes?: string[];
}
export interface GuideDepartment { id: string; name: string; about: string; topics: GuideTopic[] }

export const GUIDE: GuideDepartment[] = [
  {
    id: 'everyone', name: 'Everyone', about: 'The things every employee does, whatever their job is.',
    topics: [
      { id: 'sign-in', title: 'Sign in and change your password', steps: [
        'Open the CRM, type your email address and password, and press Login.',
        'To change your password, click your name at the top right and choose Change Password.',
        'On a shared computer, click your name and choose Logout when you are done.'
      ], notes: ['Forgot your password? Ask an admin to give you a new one.', 'Never share your password. Everything you do is saved under your name.'] },
      { id: 'find-your-way', title: 'Find your way', steps: [
        'The menu is on the left. You only see the pages that belong to your job.',
        'On a phone, press the button with three lines at the top left to open the menu.',
        'The bell at the top shows your notifications. Mute turns the sounds off.'
      ] },
      { id: 'attendance', title: 'See your attendance', menu: 'Attendance', steps: [
        'Open Attendance.',
        'Choose a date to see one day, or a month in the sheet below to see the whole month.',
        'P is present, A is absent, L is late and H is half a day.'
      ], notes: ['An admin fills in the attendance. If something is wrong, tell them the same day.'] },
      { id: 'my-kpis', title: 'See your KPIs', menu: 'My KPIs', steps: [
        'Open My KPIs and choose the month.',
        'You see each target and your result. The CRM fills in what it knows from leads, tasks and attendance. An admin fills in the rest.'
      ] },
      { id: 'my-assets', title: 'Record company items you have', menu: 'My Assets', steps: [
        'Open My Assets. It shows the laptop, phone and other company items in your name.',
        'Is something missing? Press Add an item I have, fill in the form and press Send to admin.',
        'The item waits until an admin has checked it.'
      ] },
      { id: 'report-issue', title: 'Report a problem in the CRM', menu: 'Report Issue', steps: [
        'Open Report Issue.',
        'Write on which page it happened and what went wrong. Add a screenshot if you can.',
        'Press Submit Report. Below the form you see the reports and whether they are solved.'
      ] }
    ]
  },
  {
    id: 'sales', name: 'Sales agents', about: 'From the first call to a confirmed booking.',
    topics: [
      { id: 'new-lead', title: 'Add a new lead', menu: 'Leads', steps: [
        'Open Leads and press New Lead.',
        'Fill in the name, number, destination, travel dates, number of people and where the lead came from.',
        'Choose Private or Group, and press Create.'
      ], notes: ['Leads do not come in by themselves. Add each one on the day you get it.'] },
      { id: 'find-lead', title: 'Find a lead and change its status', menu: 'Leads', steps: [
        'Open Leads. Use the tabs, such as Active, Potential and Confirmed, or the filters.',
        'Change the status with the list on the lead card.',
        'Open the lead to see its details, follow-ups and payments, or to edit it.'
      ], notes: [
        'Dead: the customer is no longer interested. The follow-ups still waiting are removed, and an admin can still see them.',
        'Cancelled asks for a reason. Confirmed opens the booking form.'
      ] },
      { id: 'follow-up', title: 'Plan and finish follow-ups', menu: 'Follow-ups', steps: [
        'Press Follow-up on the lead card, or Schedule Follow Up inside the lead.',
        'Write a title and a note, choose the date and time, and save.',
        'Open Follow-ups every morning. Start with Overdue, then Due.',
        'Press Plan to write what you will do. Press WhatsApp to open a chat with the customer.',
        'After the call, press Done, write what the customer said and press Mark Complete.'
      ], notes: ['Every open lead needs a next follow-up. Without one it is easily forgotten.'] },
      { id: 'ai-replies', title: 'Let the AI help you write a reply', menu: 'AI Replies', steps: [
        'Open AI Replies, write the customer number and press Open chat.',
        'Copy the message from WhatsApp, paste it and press Write a reply.',
        'Read the reply and change what you want. To get another one, tell the AI what to change and press Write again.',
        'Press Copy reply and paste it in WhatsApp, or press Open in WhatsApp.',
        'When the customer answers, paste the answer in the same chat.'
      ], notes: [
        'You send every message yourself, so read it first. The AI can make mistakes.',
        'An orange line means that a price is not in the checked information. Ask your manager before you send it.',
        'A red line means that a person should handle it, such as a complaint, a discount or a refund.',
        'Admins and managers add packages and prices under Checked information.'
      ] },
      { id: 'quotation', title: 'Make a quotation PDF', menu: 'Itineraries', steps: [
        'Open Itineraries, then New quotation.',
        'Type the customer number. The name appears by itself if the customer is already a lead. For a new number, write the name.',
        'Choose the travel date, where the trip starts, and whether they travel by road or air.',
        'Choose the package. Add each city with its number of nights, and choose the hotels. Add an Islamabad stay if they need one.',
        'Fill in the costs that are asked: room price, transport rent per day, fuel, jeep rides, dinner and your markup.',
        'The day plan and price appear below. Click a day to change its text.',
        'Press Send for approval. Download draft PDF is only for checking it yourself.'
      ], notes: [
        'Still needed shows what is missing. The price appears when that list is gone.',
        'Dinner is included in group packages. In private packages, add it only when the customer asks for it.',
        'Children from 3 to 7 years pay half price. The CRM does not work this out yet, so change the price yourself.'
      ] },
      { id: 'send-quotation', title: 'Send the quotation to the customer', menu: 'Itineraries', steps: [
        'Open Itineraries, then Quotations. Search by quotation number, name or phone.',
        'Click the quotation. When it says Approved, press WhatsApp or Email, or press PDF to download it.',
        'Create customer link gives a web page where the customer can approve the trip or ask for a change. Copy the link at once, because it is shown only one time.',
        'Does the customer want changes? Press Edit trip, change it, and send it for approval again.'
      ], notes: ['History keeps the earlier versions.'] },
      { id: 'images', title: 'Send ready itinerary pictures', menu: 'Itineraries', steps: [
        'Open Itineraries, then Itinerary images.',
        'Search, for example Swat 5 days, and click the picture.',
        'Press Send picture, then share, copy or download it.'
      ] },
      { id: 'confirm', title: 'Confirm a booking', menu: 'Leads', steps: [
        'On the lead, choose the status Confirmed.',
        'Add each hotel with the check-in and check-out dates, room type, number of rooms and the price agreed with the hotel.',
        'For a large group, press Per head on that hotel. Then write the number of persons and the price for one person, one night.',
        'Fill in the departure place, the guide and the vehicle. For more than one vehicle, press Add another transport.',
        'Fill in the total, the advance and how it was paid, and press Save & Confirm.',
        'Something changed later? Open the lead and press Edit Confirmation.'
      ], notes: ['The hotel price is only for our own records. It is not on the hotel voucher and not shown to the customer.'] },
      { id: 'hotel-pdf', title: 'Send each hotel its booking', menu: 'Leads', steps: [
        'Open the confirmed lead and go to Hotel bookings.',
        'Each hotel has its own PDF with the dates and rooms, but no prices. Press Download PDF, or Send.',
        'In the Agent Panel the same list is under Hotel PDFs.'
      ] },
      { id: 'payment', title: 'Record a customer payment', menu: 'Leads', steps: [
        'Open the lead and go to Payments / Deposits.',
        'Press Add Payment and fill in the amount and how it was paid.',
        'In Received in, choose the bank or cash account the money went into, such as Habib Bank or Askari Bank, and press Save.',
        'Press Confirm, add a picture of the receipt and press Confirm Payment.'
      ], notes: ['A payment counts in the accounts only after it is confirmed.', 'Refund rule: 50% is paid back if the customer cancels 10 days before the trip.'] },
      { id: 'invoice', title: 'Ask for an invoice', menu: 'Agent Panel', steps: [
        'Open Agent Panel and find the customer by number.',
        'Press Request Quote/Invoice, type invoice and press OK.',
        'An admin makes it. Open Pending Quotes, then Pending Invoices, to see it and download it.'
      ] },
      { id: 'agent-report', title: 'See your own results', menu: 'Analytics', steps: [
        'Open Analytics. Under My Lead Report choose the dates and press Generate Report.',
        'Click a number to see the leads behind it.'
      ] }
    ]
  },
  {
    id: 'manager', name: 'Sales manager', about: 'Follow the team and keep every lead moving. The steps for sales agents also apply to you.',
    topics: [
      { id: 'quick-summary', title: 'Check how an agent is doing', menu: 'Quick Summary', steps: [
        'Open Quick Summary. Choose the agent and the dates, and press Generate Summary.',
        'You see the leads by status, the follow-ups that are done and late, and what is missing. Click a number for the list.'
      ] },
      { id: 'manager-quotes', title: 'Handle quotation requests', menu: 'Manager Quotations', steps: [
        'Open Manager Quotations.',
        'Press Create Quotation on a new request, or View/Edit on one that was started.',
        'Save it and press Send for Approval. An admin approves it.'
      ], notes: ['For a full day plan with a price, use Itineraries, then New quotation. That is the faster way.'] },
      { id: 'transfer', title: 'Move leads to another agent', menu: 'Transfer Leads', steps: [
        'Open Transfer Leads and choose the agent who has the leads now.',
        'Choose the leads, then the agent who gets them.',
        'Check the summary and press Confirm Transfer. To undo it, use Revert Transfer.'
      ] },
      { id: 'hotels', title: 'Look up a hotel and its prices', menu: 'Hotel Directory', steps: [
        'Open Hotel Directory. Search by name, or click a city.',
        'Click the hotel to see its room types and prices.'
      ] },
      { id: 'day-plans', title: 'Change a ready day plan', menu: 'Itineraries', steps: [
        'Open Itineraries, then Day plans.',
        'Find the day and press Edit, or press Add day plan for a new one.',
        'Write each point on its own line and save.'
      ], notes: ['New quotations use the new text. Quotations that are already saved stay as they were.'] },
      { id: 'tours', title: 'Keep ready tours with fixed dates', menu: 'Itineraries', steps: [
        'Open Itineraries, then Tours, and press Add tour. Fill in the days, price and what is included.',
        'Add the departure dates with their price and seats under Departures.',
        'An admin approves the tour. After that it can be published.'
      ] }
    ]
  },
  {
    id: 'operations', name: 'Operations', about: 'Everything after a booking is confirmed: vouchers, real costs and prices. Most of these pages are for admins.',
    topics: [
      { id: 'voucher', title: 'Make the vouchers for the client and the tour guide', menu: 'Leads', steps: [
        'Open the confirmed lead and go to the booking voucher at the bottom.',
        'Check the hotels, departure place, vehicle and guide. Complete these requirements shows what is missing.',
        'Press Save booking details, then Generate Booking Voucher. Changes you make here to the hotels and vehicles are saved on the lead too.',
        'Two PDFs download: one for the client and one for the guide. Press Download client and guide PDFs to get them again, or Share via WhatsApp to send the guide voucher.',
        'If the booking changes later, press Regenerate Voucher and send the new one.'
      ], notes: ['The guide voucher shows how much is still to be collected from the customer, and the client voucher shows the same amount as remaining. Record all payments first, so this amount is right.'] },
      { id: 'trip-budget', title: 'Enter the real costs of a trip', menu: 'Trip Expenses', steps: [
        'Open Trip Expenses and click the booking. The costs from the quotation are already filled in.',
        'Change what was different, and press Add row for anything extra, such as entertainment.',
        'Write each jeep ride under the category Jeep ride: how many jeeps, and the cost of one.',
        'Press Save budget. The chart shows where the money goes, and you see the profit of the trip.'
      ], notes: ['Do this for every trip as soon as it ends. The accounts use these costs.'] },
      { id: 'hotel-prices', title: 'Update the hotel price list', menu: 'Hotel Directory', steps: [
        'Open Hotel Directory and press Import price list.',
        'Paste the new list and press Check list. Nothing is saved yet.',
        'Read what will change, then press Save prices.'
      ] },
      { id: 'rates', title: 'Set rates and destinations', menu: 'Itineraries', steps: [
        'Open Itineraries. The pages after Setup are Destinations, Rates, Discount limits and Payment accounts.',
        'Rates holds the fixed prices, for example for vehicles, jeeps and flights.',
        'Payment accounts holds the bank details that are printed on the last page of each quotation.'
      ] }
    ]
  },
  {
    id: 'accounts', name: 'Accounts', about: 'Keep the books. Sales, customer receipts and cost of sales are posted by themselves. You add the rest. Only admins can open this page.',
    topics: [
      { id: 'accounts-start', title: 'Set up the books, one time', menu: 'Accounts', steps: [
        'Open Accounts. The first time, you see a short form.',
        'Choose the start date of the books. The first day of a month is easiest.',
        'Add your cash and bank accounts, each with its opening balance on that date.',
        'Choose the accounts for customer receipts (cash, bank and card), and press Save.',
        'Enter the opening balances of loans, receivables and payables: press New voucher, open Less common and use the group Opening balances.'
      ], notes: ['You can change this later under Settings.'] },
      { id: 'accounts-daily', title: 'Every day', menu: 'Accounts', steps: [
        'Open Accounts. The Dashboard shows cash and bank, accounts receivable, accounts payable and net profit.',
        'Record what was paid or received today. Press the voucher you need, such as Operating expense or Vendor payments, fill in the short form and press Save.',
        'In Voucher heading, write what it is for, such as Social Media. The type is added by itself: Office Expense - Vendor Payment for Social Media. You can also write a full name, such as Lunch Expense ABC, or leave it empty.',
        'Under Vouchers, press View to look at a voucher on the page, or Download for the PDF. Each confirmed client payment is there too, as a client receipt.',
        'Client payments by account on the Dashboard shows what clients paid into each bank account, and the total.',
        'Look at Pending items. Click a line to see what is missing, and finish it.'
      ], notes: [
        'Do not enter customer receipts here. Add them on the booking.',
        'Made a mistake? Open Vouchers, find it, press Cancel and add it again. The old one stays in the list, marked as cancelled. Press Delete instead to take it out of the list and all reports.',
        'Press Change heading under a voucher to give it another name.',
        'A client receipt goes away when you delete the payment on the lead.',
        'Add a picture of the bill with Add receipt under the voucher.'
      ] },
      { id: 'accounts-t-entry', title: 'Write a T entry (debit and credit)', menu: 'Accounts', steps: [
        'Open Accounts and press T entry on the Dashboard.',
        'On the Debit side, choose the account and write the amount. Do the same on the Credit side.',
        'More than one account? Press Add a debit line or Add a credit line. Write a name when the form asks for it.',
        'Both sides must have the same total. The form shows how much is still short.',
        'Write in the narration what the entry is for, and press Save.',
        'You write it one time. The ledgers, trial balance, income statement, balance sheet and cash flow fill in from it.'
      ], notes: [
        'To see a ledger as a T, open Reports, then Trial balance and general ledger, and click an account.',
        'Sales, customer receipts, trip costs and fixed assets come in by themselves. Do not write a T entry for them.'
      ] },
      { id: 'accounts-suppliers', title: 'Pay a hotel, transporter or guide', menu: 'Accounts', steps: [
        'Open Accounts, then Bookings. Tick Show cost of sales and payables to see what is payable for each trip.',
        'Press Record vendor payment under the booking. The amount is already filled in.',
        'In Payment for, choose what you paid: Hotel, Transport, Jeep, Guide, Umrah or Other.',
        'Write the name of the vendor, so that Reports, then Accounts payable ledger, shows the ledger of each one.'
      ] },
      { id: 'accounts-month', title: 'Month end', menu: 'Accounts', steps: [
        'Fill in the attendance first. Then open Accounts, Vouchers, Payroll, choose last month and press Accrue.',
        'Press Pay next to each person when you pay the salary.',
        'Open Bank reconciliation. Tick each line that is also on your bank statement, until the difference is zero.',
        'Finish everything under Pending items on the Dashboard.',
        'Open Reports and check the trial balance, income statement and balance sheet. PDF and Excel are on each report.',
        'When all is right, open Settings, then Period closing. Nobody can change that month by accident.'
      ] },
      { id: 'accounts-reports', title: 'Which report do I need?', menu: 'Accounts', steps: [
        'Am I making a profit? Income statement.',
        'What does the company own and owe? Balance sheet.',
        'Where did the cash go? Cash flow statement, and Cash and bank book for every line.',
        'Who has to pay me? Accounts receivable aging.',
        'Whom do I have to pay? Accounts payable aging.',
        'Which trips are best? Profitability by trip, destination and agent.',
        'What does my accountant or auditor need? Trial balance and general ledger, General journal and Fixed asset register.'
      ], notes: ['In most ledgers you can click a line to see what is behind it.'] },
      { id: 'accounts-plan', title: 'Recurring expenses and budget', menu: 'Accounts', steps: [
        'Open Accounts, Settings, then Recurring expenses. Add rent, internet and other expenses that come back. On the day, the CRM reminds you under Pending items.',
        'Under Budget, write the planned revenue and expenses. Reports, then Budget variance, compares them with the actual figures.'
      ] },
      { id: 'accounts-words', title: 'What the accounting terms mean', menu: 'Accounts', steps: [
        'Revenue: what you earned from trips. It is recognised on the day the trip starts.',
        'Cost of sales: what the trips cost, such as hotels, transport and guides.',
        'Gross profit: revenue less cost of sales. Net profit: what is left after operating expenses too.',
        'Accounts receivable: what customers still have to pay you. Accounts payable: what you still have to pay suppliers.',
        'Customer advance (unearned revenue): paid for a trip that has not started. It is a liability until then.',
        'Accrued expense: a bill or salary that belongs to this month but is not paid yet.',
        'Contra entry: a transfer between your own cash and bank accounts.',
        'T entry (journal): an entry where you write the debit and the credit side yourself. Both sides have the same total.',
        'Capital and drawings: money the owner put in, and money the owner took out.',
        'Depreciation: the part of the price of equipment that becomes an expense each month.',
        'Bad debt: money a customer will never pay.',
        'Aging: how many days an amount has been overdue.'
      ] }
    ]
  },
  {
    id: 'creative', name: 'Creative and media', about: 'For content, video and design. Your tasks are on your Workspace page.',
    topics: [
      { id: 'my-tasks', title: 'Do your tasks', menu: 'My Tasks', steps: [
        'Open My Tasks. Each task shows its deadline and how important it is.',
        'Press Start when you begin. The task can then no longer be changed.',
        'When you are done, press Submit. Write what you made, add your files and press Send for Approval.',
        'Needs revision means something must change. Improve it and submit it again.'
      ], notes: ['Submit before the deadline. On-time work counts in your KPIs.'] },
      { id: 'assign-creative', title: 'Give tasks to the team', menu: 'My Tasks', steps: [
        'Only for the content manager and admins. Find the person in the Assignment Sheet.',
        'Write the task, choose the deadline and priority, add a reference file if there is one, and press Assign.',
        'When it is submitted, press Approve, or Not complete to send it back.'
      ] }
    ]
  },
  {
    id: 'technical', name: 'QA and development', about: 'Check that the CRM works, and solve what people report.',
    topics: [
      { id: 'dev-panel', title: 'Solve reported problems', menu: 'Developer Panel', steps: [
        'Open Developer Panel. It lists every problem that employees reported, with the screenshot.',
        'Set a problem to In Progress when you start and to Fixed when it works again.',
        'Test it yourself before you set it to Fixed.'
      ] },
      { id: 'technical-tasks', title: 'Do your own tasks', menu: 'My Tasks', steps: [
        'Open My Tasks and press Start on the task.',
        'Press Submit when it is ready, and write what you did.'
      ] },
      { id: 'git-history', title: 'See what changed in the CRM', menu: 'Git History', steps: [
        'Open Git History to see every change, with its date.'
      ], notes: ['Revert to This Commit brings back an older version of the whole CRM. Do not press it unless an admin has agreed.'] },
      { id: 'daily-reports', title: 'Read the daily reports', menu: 'Daily Reports', steps: [
        'Open Daily Reports and choose daily, weekly or monthly, and the date.',
        'Press Load Report to see what each employee did.'
      ] }
    ]
  },
  {
    id: 'admin', name: 'Admin', about: 'People, approvals and the whole company. Admins can also do everything in the other parts of this guide.',
    topics: [
      { id: 'admin-morning', title: 'Your morning check', menu: 'Dashboard', steps: [
        'Dashboard: late follow-ups and hot leads without a follow-up.',
        'Quotation Approvals: quotations that wait for you.',
        'Pending Invoices: invoices that agents asked for.',
        'Attendance: fill in today.',
        'Accounts: the list under Pending items.'
      ] },
      { id: 'approve', title: 'Approve a quotation', menu: 'Itineraries', steps: [
        'Open Itineraries, then Quotations, and click one that says Waiting for approval.',
        'Press PDF to read it. How it was calculated, under Edit trip, shows the costs and profit.',
        'Press Approve, or Reject and write why. The agent can send it to the customer after you approve it.'
      ], notes: ['Quotation Approvals shows the same waiting quotations. There you also press Mark as Accepted when the customer says yes. The accounts then use that price.'] },
      { id: 'make-invoice', title: 'Make an invoice', menu: 'Pending Invoices', steps: [
        'Open Pending Invoices and press Create Invoice.',
        'Check the customer, the trip, the number of people and the items. For free (FOC) people, fill in how many there are. They are for your records and are not charged.',
        'Fill in the discount and the advance, look at the preview, and press Save invoice.',
        'Press Download JPEG to send it.'
      ] },
      { id: 'users', title: 'Add an employee', menu: 'Users & Roles', steps: [
        'Open Users & Roles, then Users, and press + Create User.',
        'Fill in the name, email, a first password, the role and the salary, and press Create Employee.',
        'The role decides which pages the person sees. Ask the person to change the password on the first day.',
        'To give someone a new password, press Edit, fill it in and save.'
      ], notes: ['Give the admin role only to people who may see all money and salaries.'] },
      { id: 'fill-attendance', title: 'Fill in attendance and make salary slips', menu: 'Attendance', steps: [
        'Open Attendance and choose the date.',
        'Choose the status of each person and press Save & Lock. After that the day can no longer be changed, so check it first.',
        'After the month ends, choose the month in the sheet and press Salary Slip. Download the slip of each person.'
      ] },
      { id: 'kpis', title: 'Set KPIs and fill in results', menu: 'KPIs', steps: [
        'Open KPIs and choose the month.',
        'Click an employee and choose their job under KPIs for.',
        'Press Fill in results for what the CRM cannot know, and save.'
      ] },
      { id: 'assets', title: 'Keep track of company items', menu: 'Assets', steps: [
        'Open Assets and press Add asset for each laptop, phone or camera.',
        'Press Give to hand it to an employee, and Return when it comes back.',
        'At the top you approve items that employees filled in themselves.'
      ] },
      { id: 'assign-tasks', title: 'Give tasks to employees', menu: 'Task Management', steps: [
        'Open Task Management. Write the task in the row of the person, choose the deadline and priority, and press Assign.',
        'When it is submitted, press Approve, or Not complete to send it back.'
      ] },
      { id: 'removed', title: 'See follow-ups of dead leads', menu: 'Follow-ups', steps: [
        'Open Follow-ups and press Removed.',
        'Search by customer, phone or agent.'
      ] }
    ]
  }
];

/** Which part of the guide belongs to someone's job. */
export const guideForRole = (role?: string) => {
  const key = String(role || '').toLowerCase().replace(/\s+/g, '_');
  if (key === 'admin') return 'admin';
  if (key === 'agent') return 'sales';
  if (key.includes('manager')) return 'manager';
  if (['qa', 'quality_assurance', 'software_engineer'].includes(key)) return 'technical';
  if (['content_creator', 'video_editor'].includes(key)) return 'creative';
  return 'everyone';
};

/** Topics that hold every word of the search. */
export const searchGuide = (search: string) => {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return GUIDE;
  return GUIDE.map((department) => ({
    ...department,
    topics: department.topics.filter((topic) => {
      const text = [department.name, topic.title, topic.menu, ...topic.steps, ...(topic.notes || [])].join(' ').toLowerCase();
      return words.every((word) => text.includes(word));
    })
  })).filter((department) => department.topics.length);
};
