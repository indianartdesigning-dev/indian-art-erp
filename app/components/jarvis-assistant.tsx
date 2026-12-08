"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { JarvisActionPreview, JarvisChatMessage } from "@/lib/types/jarvis";
import type { BossMeetingAlert } from "@/lib/types/boss-meetings";

type ChatResponse =
  | {
    kind: "answer";
    answer: string;
    sources?: string[];
    createdDocument?: CreatedDocumentLink;
  }
  | { kind: "proposal"; proposal: JarvisActionPreview }
  | { error: string };

type MeetingAlertsResponse = { alerts?: BossMeetingAlert[]; error?: string };
type CreatedDocumentLink = { id: string; label: string; href: string };
type SpeechRecognitionResultItem = { transcript: string; isFinal: boolean };
type SpeechRecognitionResultEvent = { results: ArrayLike<ArrayLike<SpeechRecognitionResultItem>> };
type SpeechRecognitionErrorEvent = { error: string };
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
};
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function formatCurrency(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function isApprovalConfirmation(value: string) {
  const normalized = value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[,.!?।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /^(?:yes|y|haan|han|हाँ|हां|जी हाँ|जी हां|ok|okay|approve|approved|confirm|confirmed|proceed|execute)(?: please)?$|^(?:yes|haan|han|हाँ|हां)\s+(?:approve|confirm|proceed|execute|bana do|kar do)$|^(?:bana do|bana dijiye|kar do|kar dijiye|approve kar do|yes do it|please proceed)$/iu.test(normalized);
}

const starters = [
  "Aaj ki financial summary batao",
  "Pending payments aur overdue invoices dikhao",
  "Work management ka status summarize karo",
  "Aaj ke liye follow-up kaunse hain?",
];

export default function JarvisAssistant() {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState<JarvisChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content: "Namaste Admin. Main JARVIS hoon. Aap ERP ke kisi bhi module ke baare mein pooch sakte hain, ya ek naya work action propose kar sakte hain.",
      createdAt: new Date().toISOString(),
    },
  ]);
  const [proposal, setProposal] = useState<JarvisActionPreview | null>(null);
  const [createdDocuments, setCreatedDocuments] = useState<CreatedDocumentLink[]>([]);
  const [loading, setLoading] = useState(false);
  const [longWait, setLongWait] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState("");
  const [voiceStatusError, setVoiceStatusError] = useState(false);
  const [autoSubmitVoice, setAutoSubmitVoice] = useState(false);
  const [meetingAlerts, setMeetingAlerts] = useState<BossMeetingAlert[]>([]);
  const [dismissedAlerts, setDismissedAlerts] = useState<string[]>([]);
  const [snoozedAlerts, setSnoozedAlerts] = useState<Record<string, number>>({});
  const [alertClock, setAlertClock] = useState(0);
  const [alertError, setAlertError] = useState("");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const fallbackAfterRecognitionEndRef = useRef(false);
  const retryEnglishOnEndRef = useRef(false);
  const englishFallbackTriedRef = useRef(false);
  const autoSubmitVoiceRef = useRef(false);
  const voiceErrorRef = useRef(false);
  const discardRecordingRef = useRef(false);
  const voiceBaseMessageRef = useRef("");
  const voiceTranscriptRef = useRef("");
  const submitVoiceMessageRef = useRef<(text: string) => void>(() => undefined);
  const voiceMountedRef = useRef(true);
  const endRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const announcedMeetingIds = useRef(new Set<string>());
  const router = useRouter();

  const stopRecordingTracks = useCallback(() => {
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
    recordingStreamRef.current = null;
  }, []);

  const composeVoiceMessage = useCallback((transcript: string) => {
    const base = voiceBaseMessageRef.current.trim();
    return base ? `${base} ${transcript}`.trim() : transcript.trim();
  }, []);

  const startAudioFallback = useCallback(async () => {
    voiceErrorRef.current = false;
    setVoiceStatusError(false);
    setVoiceStatus("Speech recognition is unavailable; starting audio recording...");
    try {
      if (typeof navigator.mediaDevices?.getUserMedia !== "function" || typeof MediaRecorder === "undefined") {
        setListening(false);
        setVoiceStatusError(true);
        setVoiceStatus("Voice input is blocked or unsupported. Allow microphone access on a secure connection, or use a supported browser.");
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!voiceMountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const supportedTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4"];
      const supportsTypeCheck = typeof MediaRecorder.isTypeSupported === "function";
      const mimeType = supportsTypeCheck ? supportedTypes.find((type) => MediaRecorder.isTypeSupported(type)) : undefined;
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recordingStreamRef.current = stream;
      recorderRef.current = recorder;
      recordingChunksRef.current = [];
      discardRecordingRef.current = false;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recordingChunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        discardRecordingRef.current = true;
        setListening(false);
        setVoiceStatusError(true);
        setVoiceStatus("Audio recording failed. Check microphone permission and try again.");
        if (recorder.state !== "inactive") recorder.stop();
      };
      recorder.onstop = () => {
        const chunks = recordingChunksRef.current;
        const shouldDiscard = discardRecordingRef.current;
        recordingChunksRef.current = [];
        discardRecordingRef.current = false;
        recorderRef.current = null;
        stopRecordingTracks();
        if (!voiceMountedRef.current) return;
        setListening(false);
        if (shouldDiscard) return;
        if (!chunks.length) {
          setVoiceStatusError(true);
          setVoiceStatus("No audio was recorded. Try again and speak after recording starts.");
          return;
        }
        void (async () => {
          setVoiceStatusError(false);
          setVoiceStatus("Transcribing audio...");
          try {
            const recordedType = recorder.mimeType || chunks[0].type || "audio/webm";
            const audioType = recordedType.toLowerCase().includes("mp4") ? "audio/mp4" : "audio/webm";
            const blob = new Blob(chunks, { type: audioType });
            if (!blob.size) throw new Error("The audio recording was empty. Please try again.");
            const form = new FormData();
            form.append("audio", blob, `jarvis-audio.${blob.type.includes("mp4") ? "m4a" : "webm"}`);
            const response = await fetch("/api/jarvis/transcribe", { method: "POST", body: form, credentials: "include" });
            const data: unknown = await response.json();
            if (!voiceMountedRef.current) return;
            if (!response.ok) {
              const error = data && typeof data === "object" && "error" in data ? String(data.error) : "Voice transcription failed.";
              throw new Error(error);
            }
            if (!data || typeof data !== "object" || !("transcript" in data) || typeof data.transcript !== "string" || !data.transcript.trim()) {
              throw new Error("The transcription service returned no spoken text.");
            }
            const text = composeVoiceMessage(data.transcript.trim());
            setMessage(text);
            setVoiceStatus("Transcription ready.");
            if (autoSubmitVoiceRef.current) submitVoiceMessageRef.current(text);
          } catch (error) {
            if (!voiceMountedRef.current) return;
            setVoiceStatusError(true);
            voiceErrorRef.current = true;
            setVoiceStatus(error instanceof Error ? error.message : "Voice transcription failed. Check your connection and try again.");
          }
        })();
      };
      recorder.start(250);
      setListening(true);
      setVoiceStatus("Listening... Click the mic to stop and transcribe.");
    } catch (error) {
      stopRecordingTracks();
      recorderRef.current = null;
      setListening(false);
      setVoiceStatusError(true);
      voiceErrorRef.current = true;
      const message = error instanceof DOMException && error.name === "NotAllowedError"
        ? "Microphone access was blocked. Allow microphone permission for this site in your browser settings."
        : error instanceof DOMException && error.name === "NotFoundError"
          ? "No microphone was found. Connect a microphone and try again."
          : error instanceof Error ? error.message : "Could not start voice recording.";
      setVoiceStatus(message);
    }
  }, [composeVoiceMessage, stopRecordingTracks]);

  const startVoiceInput = () => {
    setVoiceStatus("");
    setVoiceStatusError(false);
    voiceErrorRef.current = false;
    voiceBaseMessageRef.current = message.trim();
    voiceTranscriptRef.current = "";
    englishFallbackTriedRef.current = false;
    if (!recognitionRef.current) {
      void startAudioFallback();
      return;
    }
    try {
      recognitionRef.current.lang = "hi-IN";
      recognitionRef.current.start();
    } catch {
      void startAudioFallback();
    }
  };

  const stopVoiceInput = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
      return;
    }
    recognitionRef.current?.stop();
  };

  const cancelVoiceInput = () => {
    fallbackAfterRecognitionEndRef.current = false;
    retryEnglishOnEndRef.current = false;
    voiceTranscriptRef.current = "";
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      discardRecordingRef.current = true;
      recorderRef.current.stop();
    }
    recognitionRef.current?.stop();
    setListening(false);
  };

  useEffect(() => {
    voiceMountedRef.current = true;
    const speechWindow = window as typeof window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const speechRecognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    const recordingSupported = typeof navigator.mediaDevices?.getUserMedia === "function"
      && typeof MediaRecorder !== "undefined";
    const voiceInputSupported = Boolean(speechRecognition || recordingSupported);
    queueMicrotask(() => {
      if (!voiceMountedRef.current) return;
      setVoiceSupported(voiceInputSupported);
      if (!voiceInputSupported) {
        setVoiceStatusError(true);
        setVoiceStatus("Voice input is unsupported in this browser. Use a current browser over HTTPS with microphone access.");
      }
    });
    if (speechRecognition) {
      const recognition = new speechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = "hi-IN";
      recognition.onstart = () => {
        setListening(true);
        voiceErrorRef.current = false;
        setVoiceStatusError(false);
        setVoiceStatus("Listening... Click the mic to stop.");
      };
      recognition.onend = () => {
        if (fallbackAfterRecognitionEndRef.current) {
          fallbackAfterRecognitionEndRef.current = false;
          void startAudioFallback();
          return;
        }
        if (retryEnglishOnEndRef.current) {
          retryEnglishOnEndRef.current = false;
          englishFallbackTriedRef.current = true;
          recognition.lang = "en-IN";
          setVoiceStatusError(false);
          setVoiceStatus("No Hindi speech detected; listening once in English...");
          try {
            recognition.start();
            return;
          } catch {
            void startAudioFallback();
            return;
          }
        }
        setListening(false);
        if (voiceTranscriptRef.current.trim()) {
          setVoiceStatus("Voice input ready.");
          if (autoSubmitVoiceRef.current) {
            submitVoiceMessageRef.current(composeVoiceMessage(voiceTranscriptRef.current));
          }
        } else if (!voiceErrorRef.current) {
          setVoiceStatus("No speech detected. Try again or check microphone access.");
        }
      };
      recognition.onresult = (event) => {
        const segments: string[] = [];
        for (let index = 0; index < event.results.length; index += 1) {
          const transcript = event.results[index]?.[0]?.transcript?.trim();
          if (transcript) segments.push(transcript);
        }
        const transcript = segments.join(" ").trim();
        if (transcript) {
          voiceTranscriptRef.current = transcript;
          setMessage(composeVoiceMessage(transcript));
        }
      };
      recognition.onerror = (event) => {
        if (event.error === "network") {
          fallbackAfterRecognitionEndRef.current = true;
          setVoiceStatusError(false);
          setVoiceStatus("Speech service unavailable; switching to audio recording...");
          recognition.stop();
          return;
        }
        if (event.error === "no-speech" && !englishFallbackTriedRef.current) {
          retryEnglishOnEndRef.current = true;
          return;
        }
        setListening(false);
        setVoiceStatusError(true);
        voiceErrorRef.current = true;
        setVoiceStatus(event.error === "not-allowed" || event.error === "service-not-allowed"
          ? "Microphone or speech recognition permission was blocked. Allow microphone access for this site in your browser settings."
          : event.error === "no-speech"
            ? "No speech was detected. Try again in a quieter place."
            : `Voice recognition failed (${event.error}). Try again or use the recording fallback.`);
      };
      recognitionRef.current = recognition;
    }
    return () => {
      voiceMountedRef.current = false;
      recognitionRef.current?.stop();
      if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
      stopRecordingTracks();
      recognitionRef.current = null;
    };
  }, [composeVoiceMessage, startAudioFallback, stopRecordingTracks]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, proposal, loading]);

  useEffect(() => {
    if (!loading) return;
    const timer = window.setTimeout(() => setLongWait(true), 7000);
    return () => window.clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch("/api/boss-meetings?view=alerts", { cache: "no-store", credentials: "include" })
      .then(async (response) => {
        const data = await response.json() as MeetingAlertsResponse;
        if (!response.ok) throw new Error(data.error || "Meeting reminders could not be loaded.");
        if (!active) return;
        const alerts = data.alerts ?? [];
        setMeetingAlerts(alerts);
        setAlertClock(Date.now());
        setAlertError("");
        const newAlerts = alerts.filter(({ meeting }) => !announcedMeetingIds.current.has(meeting.id));
        if (newAlerts.length) {
          newAlerts.forEach(({ meeting }) => announcedMeetingIds.current.add(meeting.id));
          setMessages((current) => [...current, ...newAlerts.map(({ meeting, kind, startsInMinutes }) => ({
            id: `meeting-alert-${meeting.id}`,
            role: "assistant" as const,
            content: kind === "tomorrow"
              ? `Admin, kal meeting hai: “${meeting.title}” at ${meeting.startTime}${meeting.clientName ? ` with ${meeting.clientName}` : ""}${meeting.location || meeting.site ? ` · ${meeting.location || meeting.site}` : ""}.`
              : `Meeting reminder: “${meeting.title}” ${startsInMinutes <= 60 ? `in ${startsInMinutes} min` : `in about ${Math.ceil(startsInMinutes / 60)} hr`} at ${meeting.startTime}${meeting.clientName ? ` · ${meeting.clientName}` : ""}${meeting.location || meeting.site ? ` · ${meeting.location || meeting.site}` : ""}.`,
            createdAt: new Date().toISOString(),
          }))]);
        }
      })
      .catch((error: unknown) => {
        if (active) setAlertError(error instanceof Error ? error.message : "Meeting reminders could not be loaded.");
      });
    return () => { active = false; };
  }, [open]);

  useEffect(() => {
    if (!open || !Object.keys(snoozedAlerts).length) return;
    const timer = window.setInterval(() => setAlertClock(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [open, snoozedAlerts]);

  const appendMessage = (role: JarvisChatMessage["role"], content: string, actionId?: string) => {
    setMessages((current) => [...current, {
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      role,
      content,
      createdAt: new Date().toISOString(),
      actionId,
    }]);
  };

  const visibleMeetingAlerts = meetingAlerts.filter(({ meeting }) => (
    !dismissedAlerts.includes(meeting.id) && (snoozedAlerts[meeting.id] ?? 0) <= alertClock
  ));

  const sendMessage = async (event?: FormEvent, messageOverride?: string) => {
    event?.preventDefault();
    const text = (messageOverride ?? message).trim();
    if (!text || loading) return;
    if (proposal && isApprovalConfirmation(text)) {
      setMessage("");
      appendMessage("user", text);
      await decideAction("approve");
      return;
    }
    setMessage("");
    appendMessage("user", text);
    setLoading(true);
    setLongWait(false);
    setProposal(null);
    try {
      const response = await fetch("/api/jarvis/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          history: messages.slice(-24).map(({ role, content }) => ({ role, content })),
        }),
        signal: AbortSignal.timeout(75_000),
      });
      const data = await response.json() as ChatResponse;
      if (!response.ok) {
        throw new Error("error" in data ? data.error : "JARVIS request failed.");
      }
      if ("kind" in data && data.kind === "proposal") {
        setProposal(data.proposal);
        appendMessage("assistant", "Main work ka preview tayyar kar raha hoon. Admin approval ke baad hi change execute hoga.", data.proposal.id);
      } else if ("kind" in data && data.kind === "answer") {
        appendMessage("assistant", data.answer);
        const createdDocument = data.createdDocument;
        if (createdDocument) setCreatedDocuments((current) => [...current, createdDocument].slice(-5));
      } else {
        throw new Error("JARVIS returned an invalid response.");
      }
    } catch (error) {
      appendMessage(
        "assistant",
        error instanceof Error && error.name === "TimeoutError"
          ? "JARVIS ka response timeout ho gaya. Please try again."
          : error instanceof Error ? error.message : "JARVIS request failed.",
      );
    } finally {
      setLoading(false);
      setLongWait(false);
    }
  };
  const decideAction = async (decision: "approve" | "reject") => {
    if (!proposal || loading) return;
    setLoading(true);
    setLongWait(false);
    try {
      const response = await fetch("/api/jarvis/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actionId: proposal.id, decision }),
      });
      const data = await response.json() as {
        success?: boolean;
        status?: string;
        error?: string;
        partial?: boolean;
        retryable?: boolean;
        completedSteps?: string[];
        data?: unknown;
      };
      if (!response.ok) {
        if (data.retryable === false) setProposal(null);
        appendMessage("assistant", data.error || "JARVIS action could not be completed.");
        return;
      }
      if (decision === "reject") {
        appendMessage("assistant", "Action reject ho gaya. Koi ERP change execute nahi hui.");
      } else {
        const completedSteps = data.completedSteps?.length ? `\n${data.completedSteps.join("\n")}` : "";
        appendMessage("assistant", `Approved action complete ho gayi: ${proposal.summary}${completedSteps}`);
        if (data.success && isRecord(data.data) && Number.isInteger(Number(data.data.id)) && Number(data.data.id) > 0) {
          const documentId = Number(data.data.id);
          const documentNumber = proposal.route === "/api/invoices"
            ? data.data.invoiceNumber
            : data.data.quotationNumber;
          if (proposal.route === "/api/invoices" || proposal.route === "/api/quotations") {
            const isInvoice = proposal.route === "/api/invoices";
            setCreatedDocuments((current) => [...current, {
              id: `${proposal.id}-${documentId}`,
              label: `View ${isInvoice ? "Invoice" : "Quotation"}${typeof documentNumber === "string" && documentNumber ? ` · ${documentNumber}` : ""}`,
              href: isInvoice ? `/invoices?invoiceId=${documentId}` : `/quotations?quotationId=${documentId}`,
            }].slice(-5));
          }
        }
      }
      setProposal(null);
    } catch (error) {
      appendMessage("assistant", error instanceof Error ? error.message : "JARVIS action failed.");
    } finally {
      setLoading(false);
      setLongWait(false);
    }
  };
  useEffect(() => {
    submitVoiceMessageRef.current = (text) => {
      void sendMessage(undefined, text);
    };
  });

  const salesItems = (proposal?.route === "/api/quotations" || proposal?.route === "/api/invoices")
    && Array.isArray(proposal.exactChanges.items)
    ? proposal.exactChanges.items.filter(isRecord)
    : [];
  const salesSubtotal = salesItems.reduce((total, item) => (
    total + (Number(item.quantity) || 0) * (Number(item.rate) || 0)
  ), 0);
  const salesDiscount = salesItems.reduce((total, item) => (
    total
      + (Number(item.quantity) || 0)
      * (Number(item.rate) || 0)
      * (Number(item.discountPercent ?? proposal?.exactChanges.discountPercent) || 0)
      / 100
  ), 0);
  const salesTax = salesItems.reduce((total, item) => (
    total
      + (Number(item.quantity) || 0)
      * (Number(item.rate) || 0)
      * (1 - (Number(item.discountPercent ?? proposal?.exactChanges.discountPercent) || 0) / 100)
      * (Number(item.gstRate) || 0)
      / 100
  ), 0);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (open) cancelVoiceInput();
          setOpen((value) => !value);
        }}
        className="fixed bottom-5 right-5 z-[70] flex h-14 items-center gap-3 rounded-full border border-cyan-300/30 bg-slate-950 px-4 text-white shadow-2xl shadow-cyan-950/30 ring-1 ring-white/10 transition hover:-translate-y-0.5 hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
        style={{ bottom: "calc(1.25rem + env(safe-area-inset-bottom, 0px))" }}
        aria-label={open ? "Close JARVIS" : "Open JARVIS"}
      >
        <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-cyan-300 to-violet-500 text-sm font-black text-slate-950">
          J
          <span className="absolute inset-0 animate-pulse rounded-full border border-cyan-200/50" />
        </span>
        <span className="hidden text-sm font-bold sm:inline">{open ? "Close JARVIS" : "Ask JARVIS"}</span>
      </button>

      {open && (
        <section
          aria-label="JARVIS AI assistant"
          className="fixed right-3 z-[70] flex h-[min(680px,calc(100dvh-120px))] w-[calc(100%-24px)] max-w-[430px] flex-col overflow-hidden rounded-3xl border border-slate-700 bg-slate-950 text-white shadow-2xl sm:right-5"
          style={{
            bottom: "calc(6rem + env(safe-area-inset-bottom, 0px))",
            height: "min(680px, calc(100dvh - 7.5rem - env(safe-area-inset-bottom, 0px)))",
          }}
        >
          <header className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-cyan-300 via-blue-400 to-violet-500 text-base font-black text-slate-950">J</div>
              <div>
                <h2 className="font-bold">JARVIS</h2>
                <p className="text-xs text-cyan-300">Admin-only ERP intelligence</p>
              </div>
            </div>
            <button type="button" onClick={() => { cancelVoiceInput(); setOpen(false); }} className="rounded-lg px-3 py-2 text-slate-400 hover:bg-slate-800 hover:text-white" aria-label="Close JARVIS">✕</button>
          </header>

          <div className="flex-1 overflow-y-auto px-4 py-4">
            {messages.length === 1 && (
              <div className="mb-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {starters.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => setMessage(starter)}
                    className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-3 text-left text-xs text-slate-200 transition hover:border-cyan-500/60 hover:bg-slate-800"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            )}

            {visibleMeetingAlerts.length > 0 && (
              <section aria-label="Upcoming Boss Meeting reminders" className="mb-4 space-y-2">
                {visibleMeetingAlerts.map(({ meeting, kind, startsInMinutes }) => (
                  <article key={meeting.id} className="rounded-xl border border-amber-400/40 bg-amber-300/10 p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-amber-300">
                      {kind === "tomorrow" ? "Tomorrow" : startsInMinutes <= 120 ? "Meeting soon" : "Meeting reminder"}
                    </p>
                    <p className="mt-1 text-sm font-bold text-white">{meeting.title}</p>
                    <p className="mt-1 text-xs leading-5 text-slate-300">
                      {meeting.meetingDate} · {meeting.startTime}–{meeting.endTime} · {meeting.mode}
                      {meeting.clientName ? ` · ${meeting.clientName}` : ""}
                      {meeting.location || meeting.site ? ` · ${meeting.location || meeting.site}` : ""}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" onClick={() => router.push("/operations#boss-meetings")} className="rounded-md bg-amber-300 px-2.5 py-1.5 text-[11px] font-bold text-slate-950">View</button>
                      <button type="button" onClick={() => { setMessage(`Reschedule meeting "${meeting.title}" to `); messageInputRef.current?.focus(); }} className="rounded-md border border-slate-600 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-800">Reschedule</button>
                      <button type="button" onClick={() => setSnoozedAlerts((current) => ({ ...current, [meeting.id]: Date.now() + 10 * 60_000 }))} className="rounded-md border border-slate-600 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-800">Snooze 10 min</button>
                      <button type="button" onClick={() => setDismissedAlerts((current) => [...new Set([...current, meeting.id])])} className="rounded-md border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-400 hover:bg-slate-800">Dismiss</button>
                    </div>
                  </article>
                ))}
              </section>
            )}
            {alertError && <p role="status" className="mb-3 text-xs text-rose-300">{alertError}</p>}

            <div className="space-y-3">
              {messages.map((entry) => (
                <div key={entry.id} className={`flex ${entry.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-6 ${entry.role === "user" ? "bg-cyan-400 text-slate-950" : "border border-slate-800 bg-slate-900 text-slate-100"}`}>
                    {entry.content}
                  </div>
                </div>
              ))}
              {createdDocuments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {createdDocuments.map((document) => (
                    <a
                      key={document.id}
                      href={document.href}
                      className="rounded-lg border border-cyan-400/40 bg-cyan-400/10 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-400/20"
                    >
                      {document.label}
                    </a>
                  ))}
                </div>
              )}
            </div>

            {proposal && (
              <div className="mt-4 rounded-2xl border border-amber-400/40 bg-amber-300/10 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-amber-300">Approval required</p>
                    <p className="mt-1 text-xs text-slate-400">{proposal.module} · {proposal.operation}</p>
                  </div>
                  <span className="rounded-full border border-amber-400/30 px-2 py-1 text-[10px] font-bold text-amber-300">30 min</span>
                </div>
                <p className="mt-3 text-sm font-semibold text-white">{proposal.summary}</p>
                <div className="mt-3 grid gap-2 text-xs">
                  {salesItems.length > 0 ? (
                    <div className="rounded-lg bg-slate-950/60 p-3 text-slate-300">
                      <p><span className="font-bold text-cyan-300">Client: </span>{String(proposal.affected.client ?? proposal.exactChanges.clientName ?? "Not specified")}</p>
                      {Boolean(proposal.affected.branch) && <p className="mt-1"><span className="font-bold text-cyan-300">Branch / city: </span>{String(proposal.affected.branch)}</p>}
                      {Boolean(proposal.affected.company) && <p className="mt-1"><span className="font-bold text-cyan-300">Issuing company: </span>{String(proposal.affected.company)}</p>}
                      <div className="mt-2 border-t border-slate-800 pt-2">
                        <p className="font-bold text-amber-300">{proposal.route === "/api/invoices" ? "Invoice summary" : "Quotation summary"}</p>
                        {salesItems.map((item, index) => {
                          const quantity = Number(item.quantity) || 0;
                          const rate = Number(item.rate) || 0;
                          const amount = Number(item.amount) || quantity * rate;
                          const itemName = String(item.productName ?? "Quotation item");
                          const unit = String(item.unit ?? "");
                          return (
                            <p key={`${itemName}-${index}`} className="mt-1">
                              <span className="font-bold text-violet-300">{itemName}: </span>
                              {quantity} {unit} × {formatCurrency(rate)} = {formatCurrency(amount)}
                              {Number(item.gstRate) > 0 ? ` · GST ${Number(item.gstRate)}%` : ""}
                            </p>
                          );
                        })}
                        <div className="mt-2 space-y-1 border-t border-slate-800 pt-2">
                          <p>Subtotal: {formatCurrency(salesSubtotal)}</p>
                          {salesDiscount > 0 && <p>Discount: −{formatCurrency(salesDiscount)}</p>}
                          <p>GST: {formatCurrency(salesTax)}</p>
                          <p className="font-semibold text-white">
                            {proposal.route === "/api/invoices" ? "Invoice total" : "Quotation total"}: {formatCurrency(salesSubtotal - salesDiscount + salesTax)}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="rounded-lg bg-slate-950/60 p-3">
                        <span className="font-bold text-cyan-300">Affected: </span>
                        <span className="text-slate-300">{JSON.stringify(proposal.affected)}</span>
                      </div>
                      <div className="rounded-lg bg-slate-950/60 p-3">
                        <span className="font-bold text-violet-300">Exact changes: </span>
                        <span className="text-slate-300">{JSON.stringify(proposal.exactChanges)}</span>
                      </div>
                    </>
                  )}
                  {proposal.preActions?.map((step, index) => (
                    <div key={`${step.entity}-${index}`} className="rounded-lg border border-cyan-400/20 bg-cyan-400/5 p-3 text-slate-300">
                      <span className="font-bold text-cyan-300">
                        {step.entity === "client" ? "Client to create: " : step.entity === "product" ? "Product to create: " : "Before the main action: "}
                      </span>
                      {step.summary}
                      {step.entity === "product" && (
                        <span className="block mt-1">
                          {String(step.exactChanges.category ?? "Category")} · {String(step.exactChanges.unit ?? "Unit")}
                          {Number.isFinite(Number(step.exactChanges.salesRate)) ? ` · ${formatCurrency(Number(step.exactChanges.salesRate))}` : ""}
                          {Number.isFinite(Number(step.exactChanges.gst)) ? ` · GST ${Number(step.exactChanges.gst)}%` : ""}
                          {step.exactChanges.active === true ? " · Active" : ""}
                        </span>
                      )}
                      {step.entity === "client" && (
                        <span className="block mt-1">
                          {String(step.exactChanges.companyName ?? step.exactChanges.name ?? "Client")}
                          {step.exactChanges.mobile ? ` · Mobile ${String(step.exactChanges.mobile)}` : ""}
                          {step.exactChanges.clientType ? ` · ${String(step.exactChanges.clientType)}` : ""}
                        </span>
                      )}
                    </div>
                  ))}
                  {proposal.nextAction && <p className="rounded-lg bg-slate-950/60 p-3 text-slate-300"><span className="font-bold text-cyan-300">On approval: </span>{proposal.nextAction}</p>}
                  {proposal.warning && <p className="rounded-lg border border-rose-400/30 bg-rose-400/10 p-3 text-rose-200">{proposal.warning}</p>}
                </div>
                <div className="mt-4 flex gap-2">
                  <button type="button" disabled={loading} onClick={() => void decideAction("approve")} className="flex-1 rounded-lg bg-emerald-400 px-3 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-50">
                    {proposal.route === "/api/products" && proposal.operation === "create" ? "Confirm & Save Product" : "Approve & Execute"}
                  </button>
                  <button type="button" disabled={loading} onClick={() => void decideAction("reject")} className="rounded-lg border border-slate-600 px-4 py-2.5 text-sm font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">Reject</button>
                </div>
                <p className="mt-2 text-center text-[11px] text-slate-400">Or reply “Haan”, “Approve”, “Yes”, or “Bana do” in this chat.</p>
              </div>
            )}
            {loading && <div role="status" aria-live="polite" className="mt-3 flex items-center gap-2 text-xs text-slate-400"><span className="h-2 w-2 animate-pulse rounded-full bg-cyan-300" />{longWait ? "JARVIS is taking longer than usual..." : "JARVIS is thinking..."}</div>}
            <div ref={endRef} />
          </div>

          <form onSubmit={sendMessage} className="border-t border-slate-800 p-3">
            <div className="flex items-end gap-2 rounded-2xl border border-slate-700 bg-slate-900 p-2 focus-within:border-cyan-400">
              {voiceSupported && (
                <button
                  type="button"
                  onClick={() => listening ? stopVoiceInput() : startVoiceInput()}
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${listening ? "animate-pulse bg-rose-500 text-white" : "bg-slate-800 text-cyan-300 hover:bg-slate-700"}`}
                  aria-label={listening ? "Stop voice input" : "Start voice input"}
                  aria-pressed={listening}
                  title={listening ? "Listening... Click to stop and transcribe" : "Start voice input"}
                >
                  <span aria-hidden="true">🎤</span>
                </button>
              )}
              <textarea
                ref={messageInputRef}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void sendMessage();
                  }
                }}
                rows={1}
                maxLength={8000}
                placeholder="JARVIS se poochiye..."
                className="max-h-28 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-sm text-white outline-none placeholder:text-slate-500"
              />
              <button type="submit" disabled={!message.trim() || loading} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cyan-400 text-slate-950 hover:bg-cyan-300 disabled:opacity-40" aria-label="Send message">➤</button>
            </div>
            {voiceSupported && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1">
                <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <input
                    type="checkbox"
                    checked={autoSubmitVoice}
                    onChange={(event) => {
                      const enabled = event.target.checked;
                      setAutoSubmitVoice(enabled);
                      autoSubmitVoiceRef.current = enabled;
                    }}
                    className="accent-cyan-400"
                  />
                  Auto-send when I stop
                </label>
                {listening && <span className="text-[11px] font-semibold text-rose-300">Listening...</span>}
              </div>
            )}
            {voiceStatus && (
              <p role={voiceStatusError ? "alert" : "status"} aria-live="polite" className={`mt-1 px-1 text-[11px] ${voiceStatusError ? "text-rose-300" : "text-slate-400"}`}>
                {voiceStatus}
              </p>
            )}
          </form>
        </section>
      )}
    </>
  );
}
