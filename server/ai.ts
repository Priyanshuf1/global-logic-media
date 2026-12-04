import { GoogleGenAI, Type } from '@google/genai';
import type { WebsiteInspectionResult } from './enrichment';
import type { AuditFinding, OutreachChannel, ProposalService } from '../src/types';

const DEFAULT_GEMINI_MODEL = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
const FALLBACK_GEMINI_MODELS = [
  DEFAULT_GEMINI_MODEL,
  'gemini-3.6-flash',
  'gemini-3.7-flash',
  'gemini-3.8-flash',
  'gemini-3.1-flash-lite',
].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('AI service key (GEMINI_API_KEY) is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function generateWithFallback(
  ai: GoogleGenAI,
  contents: string,
  config: Record<string, unknown>
) {
  let lastError: unknown;
  for (const model of FALLBACK_GEMINI_MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await ai.models.generateContent({ model, contents, config });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        const isNotFound = msg.includes('404') || msg.includes('no longer available') || msg.includes('NOT_FOUND');
        if (!isNotFound || !lastError) {
          lastError = err;
        }
        const isTransient = msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand');
        if (isNotFound) break;
        if (isTransient && attempt === 0) {
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }
        break;
      }
    }
  }
  throw lastError;
}

export interface AuditRequestInput {
  businessName: string;
  category: string;
  location: string;
  websiteUrl?: string;
  instagramUrl?: string;
  linkedinUrl?: string;
  scope: 'website' | 'social' | 'full';
  inspection?: WebsiteInspectionResult | null;
}

export async function generateAiBusinessAudit(
  input: AuditRequestInput
): Promise<Omit<AuditFinding, 'id' | 'lead_id' | 'created_at'>[]> {
  const ai = getGeminiClient();

  const inspectionSummary = input.inspection
    ? {
        reachable: input.inspection.reachable,
        finalUrl: input.inspection.finalUrl,
        httpStatus: input.inspection.httpStatus,
        loadTimeMs: input.inspection.loadTimeMs,
        usesHttps: input.inspection.usesHttps,
        title: input.inspection.title || '(missing)',
        metaDescription: input.inspection.metaDescription || '(missing)',
        h1Tags: input.inspection.h1Tags,
        h2Count: input.inspection.h2Count,
        hasViewportMeta: input.inspection.hasViewportMeta,
        hasContactForm: input.inspection.hasContactForm,
        ctaMatches: input.inspection.ctaMatches,
        hasLocalSeoSchema: input.inspection.hasLocalSeoSchema,
        pageSpeedScore: input.inspection.pageSpeedScore,
        pageSpeedNote: input.inspection.pageSpeedNote,
        discoveredContactsCount: input.inspection.contacts.length,
        error: input.inspection.error || null,
      }
    : null;

  const prompt = `
You are a senior digital marketing & conversion auditor for LeadPilot AI.
Analyze the following business strictly from the verified public evidence below.

CRITICAL HONESTY RULES:
1. NEVER present assumptions or unverified social metrics as verified facts.
2. Instagram and LinkedIn restrict unauthenticated automated inspection of post cadence, Reels views, captions, and engagement rates. For any social media finding where direct API data is unavailable, you MUST explicitly state in the "evidence" field that live profile metrics could not be verified due to platform access restrictions, and set "verified": false.
3. For website findings backed by the live HTML inspection below, cite the exact observed evidence (e.g., missing meta description, H1 tags, load time in ms, missing LocalBusiness JSON-LD, missing contact form, or unreachable URL) and set "verified": true.
4. Generate ${input.scope === 'full' ? '6 to 8' : '4 to 5'} high-signal, concrete findings covering ${
    input.scope === 'website'
      ? 'Website Audit (design/UX, mobile responsiveness, page speed, SEO titles/meta/headings, contact & lead capture, CTAs, Local SEO) and Business Growth Opportunities'
      : input.scope === 'social'
      ? 'Social Media Audit (posting consistency, Reels opportunities, branding, captions, CTAs, profile optimisation, content gaps — strictly flagging unverified platform metrics) and Social Growth Opportunities'
      : 'Website Audit, Social Media Audit, and Business Growth Opportunities (Social Media Management, Content Marketing, Local SEO, Website Design, Lead Generation, Paid Advertising)'
  }.

Business details:
- Business Name: ${input.businessName}
- Category: ${input.category}
- Location: ${input.location}
- Website URL: ${input.websiteUrl || 'Not provided'}
- Instagram URL: ${input.instagramUrl || 'Not provided'}
- LinkedIn URL: ${input.linkedinUrl || 'Not provided'}

Verified Live Website Inspection Data:
${JSON.stringify(inspectionSummary, null, 2)}
`;

  const response = await generateWithFallback(ai, prompt, {
    systemInstruction:
      'You produce strictly factual, evidence-grounded B2B marketing audits for digital agencies. Never fabricate engagement numbers, follower counts, or page speed scores that were not observed.',
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          audit_type: {
            type: Type.STRING,
            description: 'Must be one of: website, social, growth',
          },
          problem_title: { type: Type.STRING },
          problem_description: { type: Type.STRING },
          evidence: { type: Type.STRING },
          evidence_url: { type: Type.STRING },
          impact: { type: Type.STRING },
          solution: { type: Type.STRING },
          suggested_service: {
            type: Type.STRING,
            description:
              'One of: Social Media Management, Instagram Management, SEO Services, Website Design, Content Marketing, Lead Generation, Paid Advertising, Complete Digital Marketing',
          },
          priority: {
            type: Type.STRING,
            description: 'Must be High, Medium, or Low',
          },
          confidence_score: {
            type: Type.INTEGER,
            description: 'Integer 0-100 reflecting evidence certainty',
          },
          verified: {
            type: Type.BOOLEAN,
            description: 'true if backed by live inspection data; false if platform access restricted',
          },
        },
        required: [
          'audit_type',
          'problem_title',
          'problem_description',
          'evidence',
          'evidence_url',
          'impact',
          'solution',
          'suggested_service',
          'priority',
          'confidence_score',
          'verified',
        ],
      },
    },
  });

  const rawText = (response.text ?? '[]').trim();
  const parsed = JSON.parse(rawText) as Array<Record<string, unknown>>;

  return parsed.map((item) => {
    const rawType = String(item.audit_type || 'website').toLowerCase();
    const auditType: 'social' | 'website' | 'growth' =
      rawType === 'social' || rawType === 'growth' ? rawType : 'website';
    const rawPrio = String(item.priority || 'Medium');
    const priority: 'High' | 'Medium' | 'Low' =
      rawPrio === 'High' || rawPrio === 'Low' ? rawPrio : 'Medium';

    return {
      audit_type: auditType,
      problem_title: String(item.problem_title || 'Marketing Opportunity Identified'),
      problem_description: String(item.problem_description || ''),
      evidence: String(item.evidence || 'Public presence review.'),
      evidence_url: String(
        item.evidence_url ||
          (auditType === 'social'
            ? input.instagramUrl || input.linkedinUrl || input.websiteUrl || ''
            : input.websiteUrl || '')
      ),
      impact: String(item.impact || ''),
      solution: String(item.solution || ''),
      suggested_service: String(item.suggested_service || 'Complete Digital Marketing'),
      priority,
      confidence_score: Math.max(25, Math.min(100, Number(item.confidence_score) || 70)),
      verified: Boolean(item.verified),
    };
  });
}

export async function generateAiOutreach(input: {
  businessName: string;
  ownerName?: string;
  city?: string;
  country?: string;
  industry?: string;
  identifiedProblem?: string;
  suggestedSolution?: string;
  businessWebsite?: string;
  senderName: string;
  senderCompany?: string;
  channel: OutreachChannel;
  messageType: string;
  tone: string;
}): Promise<{ subject: string; message_body: string }> {
  const ai = getGeminiClient();

  const prompt = `
Write a personalised B2B outreach message for LeadPilot AI.
- Channel: ${input.channel}
- Message Type: ${input.messageType}
- Tone: ${input.tone}
- Business Name: ${input.businessName}
- Verified Contact Name: ${input.ownerName || 'Not verified (use a polite general greeting like "Hi team," or "Hi there," — NEVER invent a person\'s name)'}
- City / Country: ${input.city || ''}${input.country ? `, ${input.country}` : ''}
- Industry: ${input.industry || 'Local Business'}
- Business Website: ${input.businessWebsite || 'Not listed'}
- Identified Marketing Problem: ${input.identifiedProblem || 'Opportunities to strengthen local search & social media conversion'}
- Suggested Solution: ${input.suggestedSolution || 'Tailored content strategy and conversion optimization'}
- Sender Name: ${input.senderName}${input.senderCompany ? ` (${input.senderCompany})` : ''}

Channel length & compliance rules:
- Email: include a natural, non-spammy subject line (no ALL CAPS, no clickbait) and concise 90-140 word body with a soft opt-out line if appropriate.
- LinkedIn: leave subject empty; keep connection requests under 280 characters and messages under 110 words.
- Instagram: leave subject empty; warm, conversational DM under 90 words.
- WhatsApp Business: leave subject empty; concise, respectful message under 85 words.
- Never claim guaranteed ROI or invent facts.
`;

  const response = await generateWithFallback(ai, prompt, {
    systemInstruction:
      'You write thoughtful, high-reply-rate B2B outreach messages for digital marketing agencies. You never fabricate facts or owner names.',
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        subject: { type: Type.STRING },
        message_body: { type: Type.STRING },
      },
      required: ['subject', 'message_body'],
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    subject?: string;
    message_body?: string;
  };

  return {
    subject: input.channel === 'Email' ? String(parsed.subject || `Ideas for ${input.businessName}`) : '',
    message_body: String(parsed.message_body || ''),
  };
}

export async function generateAiProposal(input: {
  businessName: string;
  industry: string;
  services: ProposalService[] | string[];
  problems: string[];
  solutions: string[];
  deliverables: string[];
  monthlyFee: number;
  currency: string;
  duration: string;
  paymentTerms: string;
  clientRequirements: string;
  agencyName: string;
}): Promise<{
  proposal_title: string;
  executive_summary: string;
  problems: string[];
  solutions: string[];
  deliverables: string[];
}> {
  const ai = getGeminiClient();

  const prompt = `
Generate a crisp, agency-grade B2B client proposal for ${input.agencyName || 'our agency'}.
Inputs:
- Client Business Name: ${input.businessName}
- Industry: ${input.industry}
- Selected Services: ${input.services.join(', ')}
- Identified Marketing Problems: ${input.problems.join('; ') || 'Strengthen digital visibility, content consistency, and inbound lead capture'}
- Recommended Solutions: ${input.solutions.join('; ') || 'Tailored growth roadmap aligned with selected services'}
- Requested Monthly Deliverables: ${input.deliverables.join('; ') || 'Generate 5-6 concrete monthly deliverables'}
- Monthly Fee: ${input.currency} ${input.monthlyFee}
- Duration: ${input.duration}
- Payment Terms: ${input.paymentTerms}
- Client Requirements: ${input.clientRequirements || 'Standard brand assets and account access'}

Return a compelling proposal_title, a 2-paragraph executive_summary tailored to this business, and clean bullet arrays for problems (3-4 items), solutions (3-4 items), and monthly deliverables (5-6 concrete items).
`;

  const response = await generateWithFallback(ai, prompt, {
    systemInstruction:
      'You write clear, realistic, commercial B2B marketing proposals without hype or fake revenue guarantees.',
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        proposal_title: { type: Type.STRING },
        executive_summary: { type: Type.STRING },
        problems: { type: Type.ARRAY, items: { type: Type.STRING } },
        solutions: { type: Type.ARRAY, items: { type: Type.STRING } },
        deliverables: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['proposal_title', 'executive_summary', 'problems', 'solutions', 'deliverables'],
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    proposal_title?: string;
    executive_summary?: string;
    problems?: string[];
    solutions?: string[];
    deliverables?: string[];
  };

  return {
    proposal_title: String(parsed.proposal_title || `${input.services[0] || 'Growth'} Proposal for ${input.businessName}`),
    executive_summary: String(parsed.executive_summary || ''),
    problems: Array.isArray(parsed.problems) && parsed.problems.length ? parsed.problems : input.problems,
    solutions: Array.isArray(parsed.solutions) && parsed.solutions.length ? parsed.solutions : input.solutions,
    deliverables: Array.isArray(parsed.deliverables) && parsed.deliverables.length ? parsed.deliverables : input.deliverables,
  };
}
