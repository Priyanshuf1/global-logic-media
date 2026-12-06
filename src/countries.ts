export type SupportedCountry = string;

export interface CountryOption {
  code: SupportedCountry;
  label: string;
  regionCode: string;
  currency: string;
  defaultCity: string;
  center: { lat: number; lng: number };
}

/**
 * Primary agency hubs appear first (using backward-compatible codes 'UK', 'USA', 'UAE', 'India'),
 * followed alphabetically by countries worldwide so users can prospect in any market.
 */
const PRIORITY_COUNTRIES: CountryOption[] = [
  { code: 'UK', label: 'United Kingdom', regionCode: 'gb', currency: 'GBP', defaultCity: 'London', center: { lat: 51.5074, lng: -0.1278 } },
  { code: 'USA', label: 'United States', regionCode: 'us', currency: 'USD', defaultCity: 'New York', center: { lat: 40.7128, lng: -74.006 } },
  { code: 'UAE', label: 'United Arab Emirates', regionCode: 'ae', currency: 'AED', defaultCity: 'Dubai', center: { lat: 25.2048, lng: 55.2708 } },
  { code: 'India', label: 'India', regionCode: 'in', currency: 'INR', defaultCity: 'Mumbai', center: { lat: 19.076, lng: 72.8777 } },
];

type RawCountryTuple = [code: string, regionCode: string, currency: string, defaultCity: string, lat: number, lng: number];

const GLOBAL_COUNTRY_TUPLES: RawCountryTuple[] = [
  ['Afghanistan', 'af', 'AFN', 'Kabul', 34.5553, 69.2075],
  ['Albania', 'al', 'ALL', 'Tirana', 41.3275, 19.8187],
  ['Algeria', 'dz', 'DZD', 'Algiers', 36.7538, 3.0588],
  ['Andorra', 'ad', 'EUR', 'Andorra la Vella', 42.5063, 1.5218],
  ['Angola', 'ao', 'AOA', 'Luanda', -8.839, 13.2894],
  ['Argentina', 'ar', 'ARS', 'Buenos Aires', -34.6037, -58.3816],
  ['Armenia', 'am', 'AMD', 'Yerevan', 40.1792, 44.4991],
  ['Australia', 'au', 'AUD', 'Sydney', -33.8688, 151.2093],
  ['Austria', 'at', 'EUR', 'Vienna', 48.2082, 16.3738],
  ['Azerbaijan', 'az', 'AZN', 'Baku', 40.4093, 49.8671],
  ['Bahamas', 'bs', 'BSD', 'Nassau', 25.0443, -77.3504],
  ['Bahrain', 'bh', 'BHD', 'Manama', 26.2285, 50.586],
  ['Bangladesh', 'bd', 'BDT', 'Dhaka', 23.8103, 90.4125],
  ['Barbados', 'bb', 'BBD', 'Bridgetown', 13.0969, -59.6145],
  ['Belarus', 'by', 'BYN', 'Minsk', 53.9006, 27.559],
  ['Belgium', 'be', 'EUR', 'Brussels', 50.8503, 4.3517],
  ['Belize', 'bz', 'BZD', 'Belize City', 17.5046, -88.1962],
  ['Benin', 'bj', 'XOF', 'Cotonou', 6.3703, 2.3912],
  ['Bhutan', 'bt', 'BTN', 'Thimphu', 27.4728, 89.6393],
  ['Bolivia', 'bo', 'BOB', 'La Paz', -16.4897, -68.1193],
  ['Bosnia and Herzegovina', 'ba', 'BAM', 'Sarajevo', 43.8563, 18.4131],
  ['Botswana', 'bw', 'BWP', 'Gaborone', -24.6282, 25.9231],
  ['Brazil', 'br', 'BRL', 'Sao Paulo', -23.5505, -46.6333],
  ['Brunei', 'bn', 'BND', 'Bandar Seri Begawan', 4.9031, 114.9398],
  ['Bulgaria', 'bg', 'BGN', 'Sofia', 42.6977, 23.3219],
  ['Cambodia', 'kh', 'KHR', 'Phnom Penh', 11.5564, 104.9282],
  ['Cameroon', 'cm', 'XAF', 'Douala', 4.0511, 9.7679],
  ['Canada', 'ca', 'CAD', 'Toronto', 43.6532, -79.3832],
  ['Chile', 'cl', 'CLP', 'Santiago', -33.4489, -70.6693],
  ['China', 'cn', 'CNY', 'Shanghai', 31.2304, 121.4737],
  ['Colombia', 'co', 'COP', 'Bogota', 4.711, -74.0721],
  ['Costa Rica', 'cr', 'CRC', 'San Jose', 9.9281, -84.0907],
  ['Croatia', 'hr', 'EUR', 'Zagreb', 45.815, 15.9819],
  ['Cyprus', 'cy', 'EUR', 'Nicosia', 35.1856, 33.3823],
  ['Czechia', 'cz', 'CZK', 'Prague', 50.0755, 14.4378],
  ['Denmark', 'dk', 'DKK', 'Copenhagen', 55.6761, 12.5683],
  ['Dominican Republic', 'do', 'DOP', 'Santo Domingo', 18.4861, -69.9312],
  ['Ecuador', 'ec', 'USD', 'Quito', -0.1807, -78.4678],
  ['Egypt', 'eg', 'EGP', 'Cairo', 30.0444, 31.2357],
  ['El Salvador', 'sv', 'USD', 'San Salvador', 13.6929, -89.2182],
  ['Estonia', 'ee', 'EUR', 'Tallinn', 59.437, 24.7536],
  ['Ethiopia', 'et', 'ETB', 'Addis Ababa', 9.032, 38.7469],
  ['Fiji', 'fj', 'FJD', 'Suva', -18.1416, 178.4419],
  ['Finland', 'fi', 'EUR', 'Helsinki', 60.1699, 24.9384],
  ['France', 'fr', 'EUR', 'Paris', 48.8566, 2.3522],
  ['Georgia', 'ge', 'GEL', 'Tbilisi', 41.7151, 44.8271],
  ['Germany', 'de', 'EUR', 'Berlin', 52.52, 13.405],
  ['Ghana', 'gh', 'GHS', 'Accra', 5.6037, -0.187],
  ['Greece', 'gr', 'EUR', 'Athens', 37.9838, 23.7275],
  ['Guatemala', 'gt', 'GTQ', 'Guatemala City', 14.6349, -90.5069],
  ['Hong Kong', 'hk', 'HKD', 'Hong Kong', 22.3193, 114.1694],
  ['Hungary', 'hu', 'HUF', 'Budapest', 47.4979, 19.0402],
  ['Iceland', 'is', 'ISK', 'Reykjavik', 64.1466, -21.9426],
  ['Indonesia', 'id', 'IDR', 'Jakarta', -6.2088, 106.8456],
  ['Iraq', 'iq', 'IQD', 'Baghdad', 33.3152, 44.3661],
  ['Ireland', 'ie', 'EUR', 'Dublin', 53.3498, -6.2603],
  ['Israel', 'il', 'ILS', 'Tel Aviv', 32.0853, 34.7818],
  ['Italy', 'it', 'EUR', 'Milan', 45.4642, 9.19],
  ['Jamaica', 'jm', 'JMD', 'Kingston', 17.9712, -76.7936],
  ['Japan', 'jp', 'JPY', 'Tokyo', 35.6762, 139.6503],
  ['Jordan', 'jo', 'JOD', 'Amman', 31.9454, 35.9284],
  ['Kazakhstan', 'kz', 'KZT', 'Almaty', 43.222, 76.8512],
  ['Kenya', 'ke', 'KES', 'Nairobi', -1.2921, 36.8219],
  ['Kuwait', 'kw', 'KWD', 'Kuwait City', 29.3759, 47.9774],
  ['Latvia', 'lv', 'EUR', 'Riga', 56.9496, 24.1052],
  ['Lebanon', 'lb', 'LBP', 'Beirut', 33.8938, 35.5018],
  ['Lithuania', 'lt', 'EUR', 'Vilnius', 54.6872, 25.2797],
  ['Luxembourg', 'lu', 'EUR', 'Luxembourg City', 49.6116, 6.1319],
  ['Malaysia', 'my', 'MYR', 'Kuala Lumpur', 3.139, 101.6869],
  ['Maldives', 'mv', 'MVR', 'Male', 4.1755, 73.5093],
  ['Malta', 'mt', 'EUR', 'Valletta', 35.8989, 14.5146],
  ['Mauritius', 'mu', 'MUR', 'Port Louis', -20.1609, 57.5012],
  ['Mexico', 'mx', 'MXN', 'Mexico City', 19.4326, -99.1332],
  ['Moldova', 'md', 'MDL', 'Chisinau', 47.0105, 28.8638],
  ['Monaco', 'mc', 'EUR', 'Monaco', 43.7384, 7.4246],
  ['Mongolia', 'mn', 'MNT', 'Ulaanbaatar', 47.8864, 106.9057],
  ['Montenegro', 'me', 'EUR', 'Podgorica', 42.4304, 19.2594],
  ['Morocco', 'ma', 'MAD', 'Casablanca', 33.5731, -7.5898],
  ['Namibia', 'na', 'NAD', 'Windhoek', -22.5609, 17.0658],
  ['Nepal', 'np', 'NPR', 'Kathmandu', 27.7172, 85.324],
  ['Netherlands', 'nl', 'EUR', 'Amsterdam', 52.3676, 4.9041],
  ['New Zealand', 'nz', 'NZD', 'Auckland', -36.8485, 174.7633],
  ['Nigeria', 'ng', 'NGN', 'Lagos', 6.5244, 3.3792],
  ['North Macedonia', 'mk', 'MKD', 'Skopje', 41.9981, 21.4254],
  ['Norway', 'no', 'NOK', 'Oslo', 59.9139, 10.7522],
  ['Oman', 'om', 'OMR', 'Muscat', 23.588, 58.3829],
  ['Pakistan', 'pk', 'PKR', 'Karachi', 24.8607, 67.0011],
  ['Panama', 'pa', 'PAB', 'Panama City', 8.9824, -79.5199],
  ['Paraguay', 'py', 'PYG', 'Asuncion', -25.2637, -57.5759],
  ['Peru', 'pe', 'PEN', 'Lima', -12.0464, -77.0428],
  ['Philippines', 'ph', 'PHP', 'Manila', 14.5995, 120.9842],
  ['Poland', 'pl', 'PLN', 'Warsaw', 52.2297, 21.0122],
  ['Portugal', 'pt', 'EUR', 'Lisbon', 38.7223, -9.1393],
  ['Qatar', 'qa', 'QAR', 'Doha', 25.2854, 51.531],
  ['Romania', 'ro', 'RON', 'Bucharest', 44.4268, 26.1025],
  ['Rwanda', 'rw', 'RWF', 'Kigali', -1.9441, 30.0619],
  ['Saudi Arabia', 'sa', 'SAR', 'Riyadh', 24.7136, 46.6753],
  ['Senegal', 'sn', 'XOF', 'Dakar', 14.7167, -17.4677],
  ['Serbia', 'rs', 'RSD', 'Belgrade', 44.7866, 20.4489],
  ['Singapore', 'sg', 'SGD', 'Singapore', 1.3521, 103.8198],
  ['Slovakia', 'sk', 'EUR', 'Bratislava', 48.1486, 17.1077],
  ['Slovenia', 'si', 'EUR', 'Ljubljana', 46.0569, 14.5058],
  ['South Africa', 'za', 'ZAR', 'Johannesburg', -26.2041, 28.0473],
  ['South Korea', 'kr', 'KRW', 'Seoul', 37.5665, 126.978],
  ['Spain', 'es', 'EUR', 'Madrid', 40.4168, -3.7038],
  ['Sri Lanka', 'lk', 'LKR', 'Colombo', 6.9271, 79.8612],
  ['Sweden', 'se', 'SEK', 'Stockholm', 59.3293, 18.0686],
  ['Switzerland', 'ch', 'CHF', 'Zurich', 47.3769, 8.5417],
  ['Taiwan', 'tw', 'TWD', 'Taipei', 25.033, 121.5654],
  ['Tanzania', 'tz', 'TZS', 'Dar es Salaam', -6.7924, 39.2083],
  ['Thailand', 'th', 'THB', 'Bangkok', 13.7563, 100.5018],
  ['Trinidad and Tobago', 'tt', 'TTD', 'Port of Spain', 10.6549, -61.5019],
  ['Tunisia', 'tn', 'TND', 'Tunis', 36.8065, 10.1815],
  ['Turkey', 'tr', 'TRY', 'Istanbul', 41.0082, 28.9784],
  ['Uganda', 'ug', 'UGX', 'Kampala', 0.3476, 32.5825],
  ['Ukraine', 'ua', 'UAH', 'Kyiv', 50.4501, 30.5234],
  ['Uruguay', 'uy', 'UYU', 'Montevideo', -34.9011, -56.1645],
  ['Uzbekistan', 'uz', 'UZS', 'Tashkent', 41.2995, 69.2401],
  ['Vietnam', 'vn', 'VND', 'Ho Chi Minh City', 10.8231, 106.6297],
  ['Zambia', 'zm', 'ZMW', 'Lusaka', -15.3875, 28.3228],
  ['Zimbabwe', 'zw', 'USD', 'Harare', -17.8252, 31.0335],
];

export const SUPPORTED_COUNTRIES: CountryOption[] = [
  ...PRIORITY_COUNTRIES,
  ...GLOBAL_COUNTRY_TUPLES.map(([code, regionCode, currency, defaultCity, lat, lng]) => ({
    code,
    label: code,
    regionCode,
    currency,
    defaultCity,
    center: { lat, lng },
  })),
];

const COUNTRY_BY_KEY = new Map<string, CountryOption>();
for (const entry of SUPPORTED_COUNTRIES) {
  COUNTRY_BY_KEY.set(entry.code.toLowerCase(), entry);
  COUNTRY_BY_KEY.set(entry.label.toLowerCase(), entry);
  COUNTRY_BY_KEY.set(entry.regionCode.toLowerCase(), entry);
}

/** Resolve any country code/name into canonical CountryOption, allowing arbitrary global inputs too. */
export function getCountryMeta(raw: unknown): CountryOption {
  const clean = String(raw || '').trim();
  const matched = clean ? COUNTRY_BY_KEY.get(clean.toLowerCase()) : undefined;
  if (matched) return matched;
  if (clean) {
    return {
      code: clean,
      label: clean,
      regionCode: '',
      currency: 'USD',
      defaultCity: '',
      center: PRIORITY_COUNTRIES[0].center,
    };
  }
  return PRIORITY_COUNTRIES[0];
}

export function normalizeCountry(raw: unknown, fallback = 'UK'): SupportedCountry {
  const clean = String(raw || '').trim();
  if (!clean) return fallback;
  const matched = COUNTRY_BY_KEY.get(clean.toLowerCase());
  return matched ? matched.code : clean.slice(0, 80);
}
