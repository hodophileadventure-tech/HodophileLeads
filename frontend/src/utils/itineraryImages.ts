import { normalizePakistaniMobileNumber } from './bookingVoucher';

export type ItineraryImage = { group: 'private' | 'group'; title: string; file: string; thumb: string };

const image = (group: ItineraryImage['group'], title: string, file: string, thumb: string): ItineraryImage => ({ group, title, file, thumb });

// The pictures are in public/itineraries, with a small copy of each in public/itineraries/thumbs.
export const itineraryImages: ItineraryImage[] = [
  image('private', '3 Days Kashmir', '3Days-Kashmir.jpg', '3days-kashmir'),
  image('private', '3 Days Murree and Nathia Gali (from Lahore)', '3Days-Murree-&-NathiyaGali-(from-LHR).jpg', '3days-murree-nathiyagali-from-lhr'),
  image('private', '3 Days Naran', '3Days Naran itinerary.jpg', '3days-naran-itinerary'),
  image('private', '3 Days Swat and Kalam', '3Days Swat & Kalam.jpg', '3days-swat-kalam'),
  image('private', '4 Days Kashmir', '4Days-Kashmir.jpg', '4days-kashmir'),
  image('private', '4 Days Naran and Shogran', '4Day Naran & Shogran.jpg', '4day-naran-shogran'),
  image('private', '4 Days Naran and Shogran (from Lahore and Islamabad)', 'Naran & Shogran.jpg', 'naran-shogran'),
  image('private', '4 Days Swat and Kalam', '4Days-Swat-&-Kalam.jpg', '4days-swat-kalam'),
  image('private', '5 Days Kashmir and Taobat', '5Days-Kashmir-&-Taobat.jpg', '5days-kashmir-taobat'),
  image('private', '5 Days Naran and Shogran', '5Days Naran & Shogran (Private).jpg', '5days-naran-shogran-private'),
  image('private', '5 Days Naran and Shogran (from Lahore and Islamabad)', '5Days Naran & Shogran.jpg', '5days-naran-shogran'),
  image('private', '5 Days Swat and Kalam', '5Days Swat & Kalam.jpg', '5days-swat-kalam'),
  image('private', '6 Days Astore and Minimarg', '6Days Astore & Minimarg.jpg', '6days-astore-minimarg'),
  image('private', '6 Days Kashmir and Shogran', '6Days Kashmir & Shogran (Customized).jpg', '6days-kashmir-shogran-customized'),
  image('private', '6 Days Naran, Shogran and Murree', '6Days Naran Shogran & Murree.jpg', '6days-naran-shogran-murree'),
  image('private', '6 Days Skardu', '6Days Skardu itinerary.jpg', '6days-skardu-itinerary'),
  image('private', '6 Days Swat and Kashmir', '6Days-Swat-&-Kashmir.jpg', '6days-swat-kashmir'),
  image('private', '6 Days Swat and Shogran', '6Days-Swat-&-Shogran.jpg', '6days-swat-shogran'),
  image('private', '7 Days Swat and Kashmir', '7Days-Swat-&-Kashmir.jpg', '7days-swat-kashmir'),
  image('private', '8 Days Fairy Meadows and Skardu', '8Days Fairy Meadows & Skardu.jpg', '8days-fairy-meadows-skardu'),
  image('private', '10 Days Fairy Meadows, Hunza and Skardu', '10Days Fairy Meadows, Hunza & Skardu.jpg', '10days-fairy-meadows-hunza-skardu'),
  image('private', '10 Days Fairy Meadows, Skardu and Naltar', '10Days Fairy Meadows, Skardu & Naltar.jpg', '10days-fairy-meadows-skardu-naltar'),
  image('private', '10 Days Kartarpur, Nankana Sahib, Skardu and Naran', '10Days Kartarpur, Nankana Sahib, Skardu & Naran.jpg', '10days-kartarpur-nankana-sahib-skardu-naran'),
  image('private', 'Charna Island', "Charna-Island-(Sep'26).jpg (1).jpeg", 'charna-island-sep-26'),
  image('group', '10 Days Astore, Domel, Minimarg and Naran', '10 Days 9 Nights Astore Domel Minimarg and Naran Valley.jpeg', '10-days-9-nights-astore-domel-minimarg-and-naran-valley'),
  image('group', '10 Days Skardu, Deosai and Naran', '10 Days 9 Nights Skardu Deosai Naran Valley.jpeg', '10-days-9-nights-skardu-deosai-naran-valley'),
  image('group', '12 Days Hunza, Skardu, Basho and Naran', '12 days 11 night Hunza Skardu Basho and Naran Valley.jpeg', '12-days-11-night-hunza-skardu-basho-and-naran-valley'),
  image('group', '12 Days Skardu and Fairy Meadows', '12 Days 11 Nights Skardu Fairy Meadows.jpeg', '12-days-11-nights-skardu-fairy-meadows')
];

export const imageUrl = (item: ItineraryImage) => `/itineraries/${item.group}/${encodeURIComponent(item.file)}`;
export const thumbUrl = (item: ItineraryImage) => `/itineraries/thumbs/${item.group}-${item.thumb}.jpg`;

/** Every word must be in the title, so "swat 5" finds "5 Days Swat and Kalam". */
export const findImages = (group: ItineraryImage['group'], search: string) => {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return itineraryImages.filter((item) => item.group === group && words.every((word) => item.title.toLowerCase().includes(word)));
};

/** 0300 1234567 is a Pakistani number. A number from abroad needs its country code, with + or 00. */
export const whatsAppChatUrl = (phone: string) => {
  const local = normalizePakistaniMobileNumber(phone);
  if (local) return `https://wa.me/${local.slice(1)}`;
  const abroad = phone.trim().match(/^(?:\+|00)([\d\s()-]+)$/);
  const digits = abroad ? abroad[1].replace(/\D/g, '') : '';
  return /^(?!92)[1-9]\d{8,14}$/.test(digits) ? `https://wa.me/${digits}` : null;
};
