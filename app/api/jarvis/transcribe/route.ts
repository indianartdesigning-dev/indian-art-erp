import { NextResponse } from "next/server";
import { extractGeminiText, orderedGeminiModels } from "@/lib/jarvis-gemini";
import { requireBoss } from "@/lib/jarvis";

const maxAudioBytes = 15 * 1024 * 1024;

function isAudioFile(value: FormDataEntryValue | null): value is File {
  if (!(value instanceof File) || value.size === 0 || value.size > maxAudioBytes) return false;
  return ["audio/webm", "audio/mp4", "audio/m4a", "audio/x-m4a"].includes(value.type.toLowerCase());
}

async function transcribeWithOpenAI(file: File, apiKey: string) {
  const form = new FormData();
  form.append("file", file, file.name || "jarvis-audio.webm");
  form.append("model", "whisper-1");
  const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(45_000),
  });
  const result: unknown = await response.json();
  if (!response.ok) throw new Error("OpenAI transcription request failed.");
  if (!result || typeof result !== "object" || !("text" in result) || typeof result.text !== "string" || !result.text.trim()) {
    throw new Error("OpenAI returned no transcription.");
  }
  return result.text.trim();
}

async function transcribeWithGemini(file: File, apiKey: string) {
  const base64Audio = Buffer.from(await file.arrayBuffer()).toString("base64");
  const models = orderedGeminiModels(
    process.env.GEMINI_JARVIS_MODEL?.trim() || "gemini-2.5-flash-lite",
    process.env.GEMINI_JARVIS_FALLBACK_MODEL?.trim(),
  );
  for (const model of models) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: "Transcribe the spoken audio exactly in its original language. Return only the transcription, without commentary." },
                { inline_data: { mime_type: file.type, data: base64Audio } },
              ],
            }],
            generationConfig: { temperature: 0 },
          }),
          signal: AbortSignal.timeout(45_000),
        },
      );
      const result: unknown = await response.json();
      if (!response.ok) continue;
      const text = extractGeminiText(result);
      if (text) return text;
    } catch {
      continue;
    }
  }
  throw new Error("Gemini transcription request failed.");
}

export async function POST(request: Request) {
  const authError = requireBoss(request);
  if (authError) return authError;

  const openAiKey = process.env.OPENAI_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (!openAiKey && !geminiKey) {
    return NextResponse.json(
      { error: "Voice transcription is not configured. Add OPENAI_API_KEY or GEMINI_API_KEY and restart the server." },
      { status: 503 },
    );
  }

  try {
    const form = await request.formData();
    const file = form.get("audio");
    if (!isAudioFile(file)) {
      return NextResponse.json(
        { error: "A non-empty WEBM or MP4 audio recording under 15 MB is required." },
        { status: 400 },
      );
    }

    let transcript = "";
    if (openAiKey) {
      try {
        transcript = await transcribeWithOpenAI(file, openAiKey);
      } catch {
        if (!geminiKey) throw new Error("Transcription failed. Check your API key and internet connection, then try again.");
      }
    }
    if (!transcript && geminiKey) {
      try {
        transcript = await transcribeWithGemini(file, geminiKey);
      } catch {
        throw new Error("Transcription failed. Check your API key and internet connection, then try again.");
      }
    }
    if (!transcript) {
      return NextResponse.json({ error: "No speech was detected. Please try recording again." }, { status: 422 });
    }
    return NextResponse.json({ transcript });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The audio could not be transcribed.";
    const status = message.includes("under 15 MB") ? 400 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
