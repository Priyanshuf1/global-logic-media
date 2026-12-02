-- LeadPilot AI — Supabase PostgreSQL Production Migration Schema
-- Covers all 12 core tables + Row Level Security (RLS), indexes, and unique constraints.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  company_name TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'member')),
  data_retention_days INTEGER NOT NULL DEFAULT 365,
  default_country TEXT NOT NULL DEFAULT 'UK' CHECK (default_country IN ('UK', 'USA', 'UAE', 'India')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. leads
CREATE TABLE IF NOT EXISTS public.leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  business_name TEXT NOT NULL,
  category TEXT NOT NULL,
  country TEXT NOT NULL CHECK (country IN ('UK', 'USA', 'UAE', 'India')),
  state_region TEXT DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  postcode TEXT DEFAULT '',
  address TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  website TEXT DEFAULT '',
  instagram_url TEXT DEFAULT '',
  linkedin_url TEXT DEFAULT '',
  owner_name TEXT DEFAULT '',
  google_place_id TEXT DEFAULT '',
  source_url TEXT DEFAULT '',
  google_rating NUMERIC(2,1),
  review_count INTEGER,
  opening_hours TEXT DEFAULT '',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  lead_score INTEGER NOT NULL DEFAULT 0 CHECK (lead_score >= 0 AND lead_score <= 100),
  score_explanation TEXT DEFAULT '',
  main_opportunity TEXT DEFAULT '',
  suggested_service TEXT DEFAULT '',
  recommended_next_action TEXT DEFAULT '',
  lead_status TEXT NOT NULL DEFAULT 'New Lead',
  estimated_deal_value NUMERIC(12,2) NOT NULL DEFAULT 0,
  subscriber_type TEXT NOT NULL DEFAULT 'corporate' CHECK (subscriber_type IN ('corporate', 'sole_trader', 'individual', 'unknown')),
  lawful_basis TEXT DEFAULT 'Legitimate Interest (B2B)',
  notes TEXT DEFAULT '',
  followup_date TEXT DEFAULT '',
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_user_place_id
  ON public.leads (user_id, google_place_id)
  WHERE google_place_id <> '';
CREATE INDEX IF NOT EXISTS idx_leads_user_status ON public.leads (user_id, lead_status);
CREATE INDEX IF NOT EXISTS idx_leads_user_country ON public.leads (user_id, country);

-- 3. lead_contacts
CREATE TABLE IF NOT EXISTS public.lead_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  contact_type TEXT NOT NULL,
  contact_value TEXT NOT NULL,
  source_url TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'unverified',
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lead_contacts_lead ON public.lead_contacts (lead_id);

-- 4. audits
CREATE TABLE IF NOT EXISTS public.audits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  audit_type TEXT NOT NULL CHECK (audit_type IN ('social', 'website', 'growth')),
  problem TEXT NOT NULL,
  problem_description TEXT NOT NULL DEFAULT '',
  evidence TEXT NOT NULL,
  evidence_url TEXT DEFAULT '',
  impact TEXT NOT NULL,
  solution TEXT NOT NULL,
  suggested_service TEXT DEFAULT '',
  priority TEXT NOT NULL CHECK (priority IN ('High', 'Medium', 'Low')),
  confidence_score INTEGER NOT NULL CHECK (confidence_score >= 0 AND confidence_score <= 100),
  verified BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audits_lead ON public.audits (lead_id);

-- 5. outreach_messages
CREATE TABLE IF NOT EXISTS public.outreach_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  message_type TEXT NOT NULL,
  tone TEXT DEFAULT 'Professional',
  subject TEXT DEFAULT '',
  message_body TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'draft' CHECK (approval_status IN ('draft', 'approved', 'sent', 'manual_logged')),
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_outreach_lead ON public.outreach_messages (lead_id);

-- 6. campaigns
CREATE TABLE IF NOT EXISTS public.campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  campaign_name TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'draft', 'completed')),
  require_manual_approval BOOLEAN NOT NULL DEFAULT TRUE,
  stop_on_reply BOOLEAN NOT NULL DEFAULT TRUE,
  stop_on_opt_out BOOLEAN NOT NULL DEFAULT TRUE,
  steps_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_campaigns_user ON public.campaigns (user_id);

-- 7. campaign_leads
CREATE TABLE IF NOT EXISTS public.campaign_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  current_step INTEGER NOT NULL DEFAULT 1,
  next_followup_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'pending_approval',
  UNIQUE (campaign_id, lead_id)
);

-- 8. activities
CREATE TABLE IF NOT EXISTS public.activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  activity_type TEXT NOT NULL,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_activities_user_created ON public.activities (user_id, created_at DESC);

-- 9. proposals
CREATE TABLE IF NOT EXISTS public.proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  proposal_title TEXT NOT NULL,
  services JSONB NOT NULL DEFAULT '[]'::jsonb,
  price NUMERIC(12,2) NOT NULL DEFAULT 0,
  duration TEXT NOT NULL DEFAULT '3 Months',
  pdf_url TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Sent', 'Accepted', 'Declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. integrations
CREATE TABLE IF NOT EXISTS public.integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  connection_status TEXT NOT NULL DEFAULT 'Not Connected',
  encrypted_credentials TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, provider)
);

-- 11. tasks
CREATE TABLE IF NOT EXISTS public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  task_title TEXT NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. do_not_contact
CREATE TABLE IF NOT EXISTS public.do_not_contact (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  channel TEXT NOT NULL DEFAULT 'All',
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable Row Level Security (RLS) on every table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outreach_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.do_not_contact ENABLE ROW LEVEL SECURITY;

-- Strict User Isolation Policies
CREATE POLICY "profiles_own" ON public.profiles FOR ALL USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
CREATE POLICY "leads_own" ON public.leads FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "lead_contacts_own" ON public.lead_contacts FOR ALL USING (
  EXISTS (SELECT 1 FROM public.leads l WHERE l.id = lead_contacts.lead_id AND l.user_id = auth.uid())
);
CREATE POLICY "audits_own" ON public.audits FOR ALL USING (
  EXISTS (SELECT 1 FROM public.leads l WHERE l.id = audits.lead_id AND l.user_id = auth.uid())
);
CREATE POLICY "outreach_own" ON public.outreach_messages FOR ALL USING (
  EXISTS (SELECT 1 FROM public.leads l WHERE l.id = outreach_messages.lead_id AND l.user_id = auth.uid())
);
CREATE POLICY "campaigns_own" ON public.campaigns FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "campaign_leads_own" ON public.campaign_leads FOR ALL USING (
  EXISTS (SELECT 1 FROM public.campaigns c WHERE c.id = campaign_leads.campaign_id AND c.user_id = auth.uid())
);
CREATE POLICY "activities_own" ON public.activities FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "proposals_own" ON public.proposals FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "integrations_own" ON public.integrations FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "tasks_own" ON public.tasks FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "dnc_own" ON public.do_not_contact FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
