export type NavSection =
  | 'overview'
  | 'find-leads'
  | 'my-leads'
  | 'ai-audit'
  | 'outreach'
  | 'campaigns'
  | 'crm'
  | 'meetings'
  | 'proposals'
  | 'analytics'
  | 'integrations'
  | 'settings'
  | 'admin';

export type SupportedCountry = 'UK' | 'USA' | 'UAE' | 'India';

export const SUPPORTED_COUNTRIES: { code: SupportedCountry; label: string; regionCode: string; currency: string }[] = [
  { code: 'UK', label: 'United Kingdom', regionCode: 'gb', currency: 'GBP' },
  { code: 'USA', label: 'United States', regionCode: 'us', currency: 'USD' },
  { code: 'UAE', label: 'United Arab Emirates', regionCode: 'ae', currency: 'AED' },
  { code: 'India', label: 'India', regionCode: 'in', currency: 'INR' },
];

export const BUSINESS_CATEGORIES = [
  'Beauty Salon',
  'Aesthetic Clinic',
  'Dental Clinic',
  'Restaurant',
  'Cafe',
  'Real Estate Agency',
  'Property Consultant',
  'Gym',
  'Fitness Studio',
  'Ecommerce Brand',
  'Marketing Agency',
  'Hotel',
  'Retail Store',
  'Other',
] as const;

export type BusinessCategory = (typeof BUSINESS_CATEGORIES)[number];

export const PIPELINE_STAGES = [
  'New Lead',
  'Qualified',
  'Audited',
  'Contacted',
  'Follow-up',
  'Interested',
  'Meeting Booked',
  'Proposal Sent',
  'Negotiation',
  'Won',
  'Lost',
  'Do Not Contact',
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export const PROPOSAL_SERVICES = [
  'Social Media Management',
  'Instagram Management',
  'SEO Services',
  'Website Design',
  'Content Marketing',
  'Lead Generation',
  'Complete Digital Marketing',
] as const;

export type ProposalService = (typeof PROPOSAL_SERVICES)[number];

export type OutreachChannel = 'Email' | 'LinkedIn' | 'Instagram' | 'WhatsApp Business';

export const OUTREACH_CHANNELS: OutreachChannel[] = [
  'Email',
  'LinkedIn',
  'Instagram',
  'WhatsApp Business',
];

export const MESSAGE_TYPES = [
  'First contact message',
  'Connection request',
  'Follow-up message',
  'Value-based follow-up',
  'Final follow-up',
  'Meeting request',
  'Proposal follow-up',
] as const;

export type MessageType = (typeof MESSAGE_TYPES)[number];

export const TONE_OPTIONS = [
  'Professional',
  'Friendly',
  'Premium',
  'Consultative',
  'Short and direct',
] as const;

export type ToneOption = (typeof TONE_OPTIONS)[number];

export type SubscriberType = 'corporate' | 'sole_trader' | 'individual' | 'unknown';

export type UserRole = 'super_admin' | 'admin' | 'member';
export type AccessStatus = 'active' | 'pending' | 'suspended';

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  company_name: string;
  role: UserRole;
  access_status: AccessStatus;
  allowed_sections: NavSection[] | null;
  email_verified: boolean;
  auth_provider: 'email' | 'google';
  data_retention_days: number;
  default_country: SupportedCountry;
  last_login_at?: string;
  created_at: string;
}

export interface AdminUserRecord extends UserProfile {
  approved_by: string;
  approved_at: string;
  active_sessions?: number;
}

export type RegistrationMode = 'approval_required' | 'invite_only';

export interface AuthSystemStatus {
  needsSuperAdminSetup: boolean;
  registrationMode: RegistrationMode;
}

export interface Lead {
  id: string;
  user_id: string;
  business_name: string;
  category: string;
  country: SupportedCountry;
  state_region: string;
  city: string;
  postcode: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  instagram_url: string;
  linkedin_url: string;
  owner_name: string;
  google_place_id: string;
  source_url: string;
  google_rating: number | null;
  review_count: number | null;
  opening_hours: string;
  lat: number | null;
  lng: number | null;
  lead_score: number;
  score_explanation: string;
  main_opportunity: string;
  suggested_service: string;
  recommended_next_action: string;
  lead_status: PipelineStage;
  estimated_deal_value: number;
  subscriber_type: SubscriberType;
  lawful_basis: string;
  notes: string;
  followup_date: string;
  last_activity_at: string;
  created_at: string;
}

export interface LeadContact {
  id: string;
  lead_id: string;
  contact_type: 'email' | 'phone' | 'website' | 'contact_page' | 'linkedin' | 'instagram' | 'owner' | 'contact_form';
  contact_value: string;
  source_url: string;
  verification_status: 'verified' | 'syntax_valid' | 'unverified' | 'invalid';
  checked_at: string;
}

export interface AuditFinding {
  id: string;
  lead_id: string;
  audit_type: 'social' | 'website' | 'growth';
  problem_title: string;
  problem_description: string;
  evidence: string;
  evidence_url: string;
  impact: string;
  solution: string;
  suggested_service: string;
  priority: 'High' | 'Medium' | 'Low';
  confidence_score: number;
  verified: boolean;
  created_at: string;
}

export interface OutreachMessage {
  id: string;
  lead_id: string;
  lead_name?: string;
  channel: OutreachChannel;
  message_type: string;
  tone: string;
  subject: string;
  message_body: string;
  approval_status: 'draft' | 'approved' | 'sent' | 'manual_logged';
  sent_at: string | null;
  created_at: string;
}

export interface OutreachTemplate {
  id: string;
  user_id: string;
  name: string;
  channel: OutreachChannel;
  message_type: string;
  tone: string;
  subject: string;
  body: string;
  created_at: string;
}

export interface CampaignStep {
  day: number;
  title: string;
  message_type: string;
  subject: string;
  body: string;
}

export interface Campaign {
  id: string;
  user_id: string;
  campaign_name: string;
  channel: OutreachChannel;
  status: 'active' | 'paused' | 'draft' | 'completed';
  require_manual_approval: boolean;
  stop_on_reply: boolean;
  stop_on_opt_out: boolean;
  steps: CampaignStep[];
  lead_count?: number;
  replied_count?: number;
  sent_count?: number;
  created_at: string;
}

export interface CampaignLead {
  id: string;
  campaign_id: string;
  lead_id: string;
  business_name?: string;
  email?: string;
  city?: string;
  country?: string;
  current_step: number;
  next_followup_at: string | null;
  status: 'pending_approval' | 'active' | 'replied' | 'opted_out' | 'completed' | 'paused';
}

export interface Activity {
  id: string;
  user_id: string;
  lead_id: string | null;
  business_name?: string;
  activity_type: string;
  description: string;
  created_at: string;
}

export interface Proposal {
  id: string;
  user_id: string;
  lead_id: string | null;
  business_name: string;
  industry: string;
  proposal_title: string;
  services: string[];
  problems: string[];
  solutions: string[];
  deliverables: string[];
  price: number;
  currency: string;
  duration: string;
  payment_terms: string;
  client_requirements: string;
  executive_summary: string;
  status: 'Draft' | 'Sent' | 'Accepted' | 'Declined';
  pdf_url: string;
  created_at: string;
}

export interface IntegrationRecord {
  id: string;
  user_id: string;
  provider: 'google_maps' | 'gmail' | 'google_calendar' | 'linkedin' | 'instagram' | 'ai_engine';
  connection_status: 'Connected' | 'Not Connected' | 'Permission Required' | 'Error';
  account_label: string;
  last_checked_at: string;
  created_at: string;
}

export interface Task {
  id: string;
  user_id: string;
  lead_id: string | null;
  business_name?: string;
  task_title: string;
  due_date: string;
  status: 'pending' | 'completed';
  created_at: string;
}

export interface DoNotContactRecord {
  id: string;
  user_id: string;
  lead_id: string | null;
  business_name?: string;
  email?: string;
  channel: string;
  reason: string;
  created_at: string;
}

export interface PlaceSearchResult {
  google_place_id: string;
  business_name: string;
  category: string;
  country: SupportedCountry;
  city: string;
  address: string;
  phone: string;
  website: string;
  google_rating: number | null;
  review_count: number | null;
  google_maps_url: string;
  opening_hours: string;
  lat: number | null;
  lng: number | null;
  business_status?: string;
  already_saved?: boolean;
  duplicate_reason?: string;
}

export interface DashboardMetrics {
  kpis: {
    totalLeads: number;
    qualifiedLeads: number;
    newLeadsToday: number;
    leadsContacted: number;
    repliesReceived: number;
    interestedProspects: number;
    meetingsBooked: number;
    proposalsSent: number;
    convertedClients: number;
    totalRevenue: number;
  };
  byCountry: { country: string; count: number }[];
  byIndustry: { industry: string; count: number }[];
  byPipelineStage: { stage: string; count: number; value: number }[];
  outreachPerformance: { channel: string; drafted: number; approved: number; sent: number }[];
  monthlyRevenue: { month: string; revenue: number; deals: number }[];
  rates: {
    replyRate: number;
    conversionRate: number;
  };
  recentLeads: Lead[];
  recentActivities: Activity[];
  upcomingFollowups: Lead[];
  campaigns: Campaign[];
  tasks: Task[];
}

export interface ScoreBreakdown {
  total: number;
  category: 'High Priority' | 'Medium Priority' | 'Low Priority';
  dimensions: {
    businessRelevance: number;
    marketingOpportunity: number;
    contactAvailability: number;
    websiteSocialPresence: number;
    businessActivity: number;
  };
  explanation: string;
  mainOpportunity: string;
  suggestedService: string;
  recommendedNextAction: string;
  disclaimer: string;
}
