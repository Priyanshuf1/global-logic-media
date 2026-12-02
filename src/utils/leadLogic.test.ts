import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPersonalisationVariables,
  checkUkPecrCompliance,
  computeLeadScore,
  deduplicateLeads,
  escapeCsvCell,
  isSafePublicUrl,
  leadsToCsv,
  normalizeDomain,
  validateEmailSyntax,
} from './leadLogic';
import type { PlaceSearchResult } from '../types';

test('normalizeDomain strips protocol, www, and path', () => {
  assert.equal(normalizeDomain('https://www.MayfairDental.co.uk/contact?ref=1'), 'mayfairdental.co.uk');
  assert.equal(normalizeDomain('http://salon-dubai.ae/about'), 'salon-dubai.ae');
  assert.equal(normalizeDomain(''), '');
});

test('isSafePublicUrl blocks SSRF targets and allows valid public websites', () => {
  assert.equal(isSafePublicUrl('https://mayfairdental.co.uk'), true);
  assert.equal(isSafePublicUrl('http://127.0.0.1:3000/admin'), false);
  assert.equal(isSafePublicUrl('http://localhost/secret'), false);
  assert.equal(isSafePublicUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isSafePublicUrl('http://10.0.0.1/internal'), false);
  assert.equal(isSafePublicUrl('http://192.168.1.10/'), false);
  assert.equal(isSafePublicUrl('http://172.16.0.5/'), false);
  assert.equal(isSafePublicUrl('javascript:alert(1)'), false);
  assert.equal(isSafePublicUrl('file:///etc/passwd'), false);
});

test('validateEmailSyntax distinguishes real business emails from invalid ones', () => {
  assert.equal(validateEmailSyntax('hello@mayfairdental.co.uk').valid, true);
  assert.equal(validateEmailSyntax('bad-email').valid, false);
  assert.equal(validateEmailSyntax('noreply@example.com').valid, false);
});

test('computeLeadScore produces bounded 0-100 score and accurate priority tier', () => {
  const high = computeLeadScore({
    category: 'Aesthetic Clinic',
    country: 'UK',
    website: 'https://auraclinic.co.uk',
    phone: '+44 20 7946 0101',
    email: 'hello@auraclinic.co.uk',
    instagram_url: 'https://instagram.com/auraclinic',
    linkedin_url: 'https://linkedin.com/company/auraclinic',
    google_rating: 4.1,
    review_count: 110,
    highPriorityFindingsCount: 3,
  });

  assert.ok(high.total >= 80 && high.total <= 100);
  assert.equal(high.category, 'High Priority');
  assert.ok(high.disclaimer.toLowerCase().includes('not proof'));

  const low = computeLeadScore({
    category: 'Other',
    country: 'India',
    website: '',
    phone: '',
    email: '',
    google_rating: 4.9,
    review_count: 0,
  });
  assert.ok(low.total < 60);
  assert.equal(low.category, 'Low Priority');
});

test('deduplicateLeads removes duplicates by Place ID, domain, and name+city', () => {
  const existing = [
    {
      google_place_id: 'ChIJ_1',
      website: 'https://www.clinic-one.co.uk',
      business_name: 'Clinic One',
      city: 'London',
    },
  ];

  const makeCandidate = (overrides: Partial<PlaceSearchResult>): PlaceSearchResult => ({
    google_place_id: 'ChIJ_new',
    business_name: 'Fresh Studio',
    category: 'Beauty Salon',
    country: 'UK',
    city: 'Manchester',
    address: '10 King St',
    phone: '+44 161 000 0000',
    website: 'https://freshstudio.co.uk',
    google_rating: 4.5,
    review_count: 42,
    google_maps_url: 'https://maps.google.com/?cid=1',
    opening_hours: '',
    lat: 53.48,
    lng: -2.24,
    ...overrides,
  });

  const { unique, duplicates } = deduplicateLeads(
    [
      makeCandidate({ google_place_id: 'ChIJ_1', website: 'https://other.co.uk', business_name: 'Other Name' }),
      makeCandidate({ google_place_id: 'ChIJ_2', website: 'https://clinic-one.co.uk/home', business_name: 'Renamed' }),
      makeCandidate({ google_place_id: 'ChIJ_3', website: '', business_name: 'Clinic One!', city: 'London' }),
      makeCandidate({ google_place_id: 'ChIJ_4', website: 'https://brandnew.co.uk', business_name: 'Brand New', city: 'Leeds' }),
    ],
    existing
  );

  assert.equal(unique.length, 1);
  assert.equal(unique[0].google_place_id, 'ChIJ_4');
  assert.equal(duplicates.length, 3);
});

test('escapeCsvCell neutralizes formula injection and leadsToCsv formats cleanly', () => {
  assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(escapeCsvCell('London, UK'), '"London, UK"');
  const csv = leadsToCsv([{ business_name: 'Acme, Ltd', country: 'UK', lead_score: 84 }]);
  assert.ok(csv.includes('"Acme, Ltd"'));
  assert.ok(csv.includes('84'));
});

test('applyPersonalisationVariables replaces all supported placeholders', () => {
  const result = applyPersonalisationVariables(
    'Hi [Name], ideas for [Business Name] in [City] ([Industry]).',
    {
      ownerName: 'Priya',
      businessName: 'Lumina Aesthetics',
      city: 'Dubai',
      industry: 'Aesthetic Clinic',
    }
  );
  assert.equal(result, 'Hi Priya, ideas for Lumina Aesthetics in Dubai (Aesthetic Clinic).');
});

test('checkUkPecrCompliance blocks suppressed leads and warns on UK sole traders', () => {
  assert.equal(checkUkPecrCompliance('UK', 'corporate', true).allowed, false);
  const sole = checkUkPecrCompliance('UK', 'sole_trader', false);
  assert.equal(sole.requiresPriorConsent, true);
  const corp = checkUkPecrCompliance('UK', 'corporate', false);
  assert.equal(corp.requiresPriorConsent, false);
});
