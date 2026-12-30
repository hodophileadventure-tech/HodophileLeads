export type KnownRide = {
  name: string;
  /** Finds the day plan that already describes this ride. */
  day?: RegExp;
  /** A ride that is part of the journey there, and so needs no day of its own. */
  arrival?: string;
  /** A trip has only one of the rides that share this word. */
  oneOf?: string;
};

/** The company's jeep rides for each destination. */
export const JEEP_RIDES: Record<string, KnownRide[]> = {
  kalam: [{ name: 'Blue Lake', oneOf: 'lake' }, { name: 'Mahodand Lake', day: /mahodand/i, oneOf: 'lake' }, { name: 'Dhamaka Lake', day: /dhamaka/i, oneOf: 'lake' }],
  kashmir: [{ name: 'Taobat', day: /taobat/i }, { name: 'Arang Kel', day: /arang ?kel/i }, { name: 'Ratti Gali', day: /ratti ?gali/i }],
  naran: [{ name: 'Lake Saif ul Malook', day: /saif ?ul/i }],
  shogran: [{ name: 'Siri Paye', day: /siri|shogran valley/i }],
  'fairy meadows': [{ name: 'Fairy Meadows', arrival: 'Jeep ride from Raikot Bridge to Tattu, then the walk to Fairy Meadows.' }],
  astore: [{ name: 'Minimarg', day: /minimarg/i }, { name: 'Tarashing', day: /tarashing/i }, { name: 'Rama Lake', day: /rama lake/i }],
  skardu: [{ name: 'Basho Valley', day: /basho/i }, { name: 'Deosai Plains', day: /deosai/i }, { name: 'Chunda Valley', day: /chunda/i }, { name: 'Bilamik', day: /bilami/i }],
  hunza: [{ name: 'Naltar Valley', day: /naltar/i }, { name: 'Hopper Valley', day: /hopp?[ea]r/i }]
};

/** Rides of which only one can be chosen, for example Blue Lake, Mahodand Lake or Dhamaka Lake. */
export const eitherRides = (place: string) => {
  const groups = new Map<string, string[]>();
  ridesIn(place).forEach((ride) => { if (ride.oneOf) groups.set(ride.oneOf, [...(groups.get(ride.oneOf) || []), ride.name]); });
  return [...groups.values()];
};

export const ridesIn = (place: string) => JEEP_RIDES[place.trim().toLowerCase()] || [];

/** What the agent can choose: the list above, and any other jeep day an admin has written. */
export const rideNames = (place: string, jeepDays: string[]) => {
  const known = ridesIn(place);
  const others = jeepDays.filter((title) => !known.some((ride) => ride.day?.test(title) || ride.name.toLowerCase() === title.trim().toLowerCase()));
  return [...new Set([...known.map((ride) => ride.name), ...others])];
};
