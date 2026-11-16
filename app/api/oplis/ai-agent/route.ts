import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

// Google API ke latest active models
const CANDIDATE_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.8-flash'
];

async function callGeminiWithFallback(apiKey: string, contents: any[]) {
  let lastError = '';

  for (const model of CANDIDATE_MODELS) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 20000);

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const payload: any = {
        contents,
        generationConfig: {
          temperature: 0.1,
          response_mime_type: 'application/json'
        }
      };

      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      clearTimeout(timeoutId);
      const data = await res.json();

      if (res.ok && data.candidates?.[0]?.content?.parts?.[0]?.text) {
        let raw = data.candidates[0].content.parts[0].text.trim();
        raw = raw.replace(/^```json/i, '').replace(/^```/i, '').replace(/```$/i, '').trim();
        return JSON.parse(raw);
      }

      lastError = data.error?.message || `Status ${res.status}`;
      console.warn(`[Gemini Fallback] Model ${model} failed, trying next... Error: ${lastError}`);
    } catch (err: any) {
      lastError = err.message || 'Network/timeout';
      console.warn(`[Gemini Fallback] Error with ${model}:`, err);
    }
  }

  throw new Error(lastError);
}

export async function POST(req: Request) {
  try {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json({ 
        success: false, 
        error: '.env.local mein GEMINI_API_KEY nahi mili. Dev server restart karein.' 
      }, { status: 500 });
    }

    const body = await req.json();
    const { imageBase64, mimeType, rawText } = body;

    // 1. Visiting Card OCR (Vision)
    if (imageBase64) {
      const prompt = `Extract all details from this Indian bank / corporate visiting card into strict JSON:
{
  "officer_name": "Full name of the officer",
  "designation": "Designation (e.g. Chief Manager, AGM, GM)",
  "bank_organisation": "Bank/Entity name (e.g. Central Bank of India, Canara Bank)",
  "state_name": "Indian State (e.g. Madhya Pradesh, Chhattisgarh)",
  "circle_zone_branch": "Branch or Circle Office name (e.g. Branch Mandideep)",
  "office_type": "One of: 'Circle Office (CO)', 'Zonal Office (ZO)', 'Regional Office (RO)', 'Head Office (HO)', 'Branch Office (BO)'",
  "contact_mobile": "Primary mobile number (prefer +91)",
  "official_email": "Official email address",
  "department_section": "Department or section",
  "power_level": 3,
  "power_role_type": "One of: 'Decision Maker', 'Recommender', 'Influencer', 'Evaluator', 'Gatekeeper', 'Other'",
  "relationship_warmth": "Warm",
  "meeting_summary": "Visiting card scanned for liaisoning",
  "next_action_item": "Initial introduction and empanelment inquiry",
  "target_action_date": "YYYY-MM-DD"
}
Rules:
- Accurately read Hindi and English text on the card.
- Output ONLY pure JSON.`;

      const contents = [
        {
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: mimeType || 'image/jpeg',
                data: imageBase64
              }
            }
          ]
        }
      ];

      const parsed = await callGeminiWithFallback(apiKey, contents);
      return NextResponse.json({ success: true, extracted: parsed });
    }

    // 2. Voice Note Audio/Text Parsing
    if (rawText) {
      const prompt = `Extract Indian government/bank liaisoning metadata from this note:
"${rawText}"
Return strict JSON with keys: officer_name, designation, bank_organisation, state_name, circle_zone_branch, office_type, department_section, power_level, power_role_type, relationship_warmth, meeting_summary, next_action_item, target_action_date, assigned_internal_user.`;

      const contents = [{ parts: [{ text: prompt }] }];
      const parsed = await callGeminiWithFallback(apiKey, contents);
      return NextResponse.json({ success: true, extracted: parsed });
    }

    return NextResponse.json({ success: false, error: 'No payload provided' }, { status: 400 });
  } catch (err: any) {
    console.error('AI Route Crash:', err);
    return NextResponse.json({ 
      success: false, 
      error: err.message || 'AI processing error.' 
    }, { status: 500 });
  }
}