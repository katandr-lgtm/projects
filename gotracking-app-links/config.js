// Plans and marketplaces, shared by the worker and the website pages.

export const PLANS = {
  free: { key: 'free', name: 'Free', price: 0, clickLimit: 1000, label: '1,000 clicks per month' },
  // Sold as "unlimited". clickLimit is the fair-use cap: crossing it only emails the owner.
  pro: { key: 'pro', name: 'Pro', price: 10, clickLimit: 200000, label: 'Unlimited clicks' },
};

// Amazon marketplaces the service accepts as destinations.
export const MARKETPLACES = {
  'amazon.com': 'United States',
  'amazon.ca': 'Canada',
  'amazon.com.mx': 'Mexico',
  'amazon.com.br': 'Brazil',
  'amazon.co.uk': 'United Kingdom',
  'amazon.de': 'Germany',
  'amazon.fr': 'France',
  'amazon.it': 'Italy',
  'amazon.es': 'Spain',
  'amazon.nl': 'Netherlands',
  'amazon.se': 'Sweden',
  'amazon.pl': 'Poland',
  'amazon.com.be': 'Belgium',
  'amazon.com.tr': 'Turkey',
  'amazon.ie': 'Ireland',
  'amazon.ae': 'United Arab Emirates',
  'amazon.sa': 'Saudi Arabia',
  'amazon.eg': 'Egypt',
  'amazon.in': 'India',
  'amazon.co.jp': 'Japan',
  'amazon.sg': 'Singapore',
  'amazon.com.au': 'Australia',
};

