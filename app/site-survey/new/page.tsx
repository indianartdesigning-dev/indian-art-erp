"use client";

import Link from "next/link";
import NextImage from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, PointerEvent, ReactNode } from "react";
import { downloadSiteSurveyPdf } from "@/lib/site-survey-pdf";
import { formatAadhaarNumber, hasAadhaarNumberFormat, normalizeAadhaarNumber } from "@/lib/aadhaar";
import WorkflowNavigation from "@/components/workflow-navigation";
import {
  BRANDING_MATERIALS,
  FLOOR_LEVELS,
  INFRASTRUCTURE_CHECKS,
  MOUNTING_TYPES,
  REPAIR_CATEGORIES,
  SCREEN_PLACEMENTS,
  SCREEN_TYPES,
  SURVEY_SIZES,
  formatGsbAvailableSize,
  type GsbCondition,
  type ScreenCondition,
  type SiteSurveyPhoto,
  type SiteSurveyRecord,
  type SurveyItem,
} from "@/lib/types/site-survey";
import type { WorkerModuleId } from "@/lib/types/worker-access";

type SurveyDraft = Omit<SiteSurveyRecord, "id" | "createdAt" | "updatedAt" | "photos" | "items"> & { items: SurveyItem[] };
type Marking = { id: string; kind: "box" | "arrow"; x: number; y: number; width: number; height: number };
type PhotoDraft = { id: string; localUrl: string; caption: string; capturedAt: string; latitude: string; longitude: string; itemId: string; markings: Marking[] };
type SurveySession = { user?: { name?: string; role?: string; permissions?: WorkerModuleId[] } | null; error?: string };
type SurveyItemKey<T = SurveyItem> = T extends SurveyItem ? keyof T : never;
type SurveyItemValue<K extends SurveyItemKey, T = SurveyItem> = T extends unknown ? K extends keyof T ? T[K] : never : never;

const inputClass = "mt-2 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-3 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/15";
const labelClass = "block text-xs font-semibold tracking-wide text-slate-300";
const buttonClass = "rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50";

const blankCondition = (): GsbCondition => ({
  availableSize: SURVEY_SIZES[0],
  proposedSize: SURVEY_SIZES[0],
  mountingType: MOUNTING_TYPES[0],
  floorLevel: FLOOR_LEVELS[0],
  electricalReady: false,
  scaffoldingRequired: false,
});

const blankScreen = (): ScreenCondition => ({
  screenType: SCREEN_TYPES[0],
  proposedPlacement: SCREEN_PLACEMENTS[0],
  infrastructureChecks: [],
  repairCategories: [],
});

function newSurveyItem(category: SurveyItem["category"], label?: string): SurveyItem {
  const base = {
    id: crypto.randomUUID(),
    label: label ?? `${category === "gsb" ? "GSB signboard" : category === "branding" ? "Branch branding" : "Digital screen"} 1`,
    width: "",
    height: "",
    unit: "Feet" as const,
    groundLevel: FLOOR_LEVELS[0],
    electricalPoints: "",
    scaffoldingRequired: false,
  };
  if (category === "gsb") {
    return {
      ...base,
      category,
      condition: "New",
      availableSize: "",
      maximumPossibleSize: "",
      scaffoldingSize: "",
      mountingType: MOUNTING_TYPES[0],
    };
  }
  if (category === "branding") return { ...base, category, material: BRANDING_MATERIALS[0] };
  return {
    ...base,
    category,
    condition: "New",
    screenType: SCREEN_TYPES[0],
    proposedPlacement: SCREEN_PLACEMENTS[0],
    infrastructureChecks: [],
    repairCategories: [],
  };
}

function blankSurvey(): SurveyDraft {
  return {
    surveyDate: new Date().toISOString().slice(0, 10),
    surveyor: {
      name: "",
      companyName: "",
      address: "",
      contactNumber: "",
      aadhaarNumber: "",
      aadhaarCardPhoto: null,
      selfiePhoto: null,
    },
    bankClientName: "",
    branchName: "",
    branchCode: "",
    location: { mode: "auto", latitude: "", longitude: "" },
    siteIncharge: { name: "", phone: "", email: "" },
    gsb: { new: blankCondition(), old: blankCondition() },
    branding: { width: "", height: "", unit: "Feet", material: BRANDING_MATERIALS[0] },
    screens: { new: blankScreen(), old: blankScreen() },
    items: [
      newSurveyItem("gsb", "GSB Signboard 1"),
      newSurveyItem("branding", "Branch Branding 1"),
      newSurveyItem("screen", "Digital Screen 1"),
    ],
  };
}

function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={`${labelClass}${wide ? " sm:col-span-2" : ""}`}><span>{label}</span>{children}</label>;
}

function SelectInput<T extends string>({
  value, options, onChange,
}: { value: T; options: readonly T[]; onChange: (value: T) => void }) {
  return (
    <select className={inputClass} value={value} onChange={(event) => onChange(event.target.value as T)}>
      {options.map((option) => <option key={option} value={option}>{option}</option>)}
    </select>
  );
}

function Section({
  number, title, description, children,
}: { number: string; title: string; description: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/65 p-5 shadow-xl shadow-black/10 sm:p-7">
      <div className="mb-6 flex items-start gap-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-400/10 font-mono text-sm font-bold text-emerald-300">{number}</span>
        <div><h2 className="text-lg font-bold text-white">{title}</h2><p className="mt-1 text-sm text-slate-400">{description}</p></div>
      </div>
      {children}
    </section>
  );
}

function CheckOption({
  label, checked, onChange,
}: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2 text-sm text-slate-300 transition hover:border-slate-600">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="h-4 w-4 accent-emerald-400" />
      {label}
    </label>
  );
}

function MultiSelectChecks<T extends string>({
  title, options, selected, onChange,
}: { title: string; options: readonly T[]; selected: T[]; onChange: (value: T[]) => void }) {
  const toggle = (option: T, checked: boolean) => onChange(checked
    ? [...selected, option]
    : selected.filter((item) => item !== option));
  return (
    <div className="sm:col-span-2">
      <p className={labelClass}>{title}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {options.map((option) => <CheckOption key={option} label={option} checked={selected.includes(option)} onChange={(checked) => toggle(option, checked)} />)}
      </div>
    </div>
  );
}

function SurveyItemFields({ item, onChange }: { item: SurveyItem; onChange: (value: SurveyItem) => void }) {
  const field = <K extends SurveyItemKey,>(key: K, value: SurveyItemValue<K>) => onChange({ ...item, [key]: value } as SurveyItem);
  const availableGsbSize = item.category === "gsb"
    ? formatGsbAvailableSize(item.width, item.height, item.unit)
      || (!item.width.trim() && !item.height.trim() ? item.availableSize : "")
    : "";
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <Field label="ITEM NAME"><input className={inputClass} required maxLength={120} value={item.label} onChange={(event) => field("label", event.target.value)} /></Field>
      <Field label="WIDTH"><input className={inputClass} type="number" min="0" step="any" value={item.width} onChange={(event) => field("width", event.target.value)} placeholder="Measured width" /></Field>
      <Field label="HEIGHT"><input className={inputClass} type="number" min="0" step="any" value={item.height} onChange={(event) => field("height", event.target.value)} placeholder="Measured height" /></Field>
      <Field label="MEASUREMENT UNIT"><SelectInput value={item.unit} options={["Feet", "Inches", "MM"] as const} onChange={(value) => field("unit", value)} /></Field>
      <Field label="GROUND / FLOOR LEVEL"><SelectInput value={item.groundLevel} options={FLOOR_LEVELS} onChange={(value) => field("groundLevel", value)} /></Field>
      {item.category === "gsb" && <>
        <Field label="GSB STATUS"><SelectInput value={item.condition} options={["New", "Old"] as const} onChange={(value) => field("condition", value)} /></Field>
        <Field label="AVAILABLE SIZE"><input className={inputClass} readOnly value={availableGsbSize} placeholder="Enter width and height above" /></Field>
        <Field label="MAXIMUM POSSIBLE SIZE"><input className={inputClass} maxLength={50} value={item.maximumPossibleSize ?? ""} onChange={(event) => field("maximumPossibleSize", event.target.value)} placeholder="e.g. 12x5 ft" /></Field>
        <Field label="MOUNTING TYPE"><SelectInput value={item.mountingType} options={MOUNTING_TYPES} onChange={(value) => field("mountingType", value)} /></Field>
      </>}
      {item.category === "branding" && <Field label="BRANDING MATERIAL"><SelectInput value={item.material} options={BRANDING_MATERIALS} onChange={(value) => field("material", value)} /></Field>}
      {item.category === "screen" && <>
        <Field label="SCREEN STATUS"><SelectInput value={item.condition} options={["New", "Old"] as const} onChange={(value) => field("condition", value)} /></Field>
        <Field label="SCREEN TYPE"><SelectInput value={item.screenType} options={SCREEN_TYPES} onChange={(value) => field("screenType", value)} /></Field>
        <Field label="PROPOSED PLACEMENT"><SelectInput value={item.proposedPlacement} options={SCREEN_PLACEMENTS} onChange={(value) => field("proposedPlacement", value)} /></Field>
        <MultiSelectChecks title="POWER / INFRASTRUCTURE" options={INFRASTRUCTURE_CHECKS} selected={item.infrastructureChecks} onChange={(value) => field("infrastructureChecks", value)} />
        <MultiSelectChecks title="REPAIR CATEGORIES" options={REPAIR_CATEGORIES} selected={item.repairCategories} onChange={(value) => field("repairCategories", value)} />
      </>}
      <Field label="ELECTRICAL POINTS" wide><input className={inputClass} maxLength={500} value={item.electricalPoints} onChange={(event) => field("electricalPoints", event.target.value)} placeholder="Number, position, or notes" /></Field>
      {item.category === "gsb"
        ? <>
          <Field label="SCAFFOLDING REQUIRED"><SelectInput value={item.scaffoldingRequired ? "Yes" : "No"} options={["Yes", "No"] as const} onChange={(value) => onChange({
            ...item,
            scaffoldingRequired: value === "Yes",
            scaffoldingSize: value === "Yes" ? item.scaffoldingSize ?? "" : "",
          })} /></Field>
          {item.scaffoldingRequired && <Field label="SCAFFOLDING SIZE / DIMENSIONS"><input className={inputClass} maxLength={50} value={item.scaffoldingSize ?? ""} onChange={(event) => field("scaffoldingSize", event.target.value)} placeholder="Enter required scaffolding dimensions" /></Field>}
        </>
        : <div className="sm:col-span-2 lg:col-span-3"><CheckOption label="Scaffolding required" checked={item.scaffoldingRequired} onChange={(value) => field("scaffoldingRequired", value)} /></div>}
    </div>
  );
}

function drawMarking(context: CanvasRenderingContext2D, marking: Marking, width: number, height: number) {
  const x = marking.x * width;
  const y = marking.y * height;
  const endX = (marking.x + marking.width) * width;
  const endY = (marking.y + marking.height) * height;
  context.strokeStyle = "#fb4b4b";
  context.fillStyle = "#fb4b4b";
  context.lineWidth = Math.max(3, width / 350);
  if (marking.kind === "box") {
    context.strokeRect(x, y, endX - x, endY - y);
    return;
  }
  const angle = Math.atan2(endY - y, endX - x);
  const headLength = Math.max(14, width / 24);
  context.beginPath();
  context.moveTo(x, y);
  context.lineTo(endX, endY);
  context.moveTo(endX, endY);
  context.lineTo(endX - headLength * Math.cos(angle - Math.PI / 6), endY - headLength * Math.sin(angle - Math.PI / 6));
  context.moveTo(endX, endY);
  context.lineTo(endX - headLength * Math.cos(angle + Math.PI / 6), endY - headLength * Math.sin(angle + Math.PI / 6));
  context.stroke();
}

function drawPhotoStamp(context: CanvasRenderingContext2D, width: number, height: number, capturedAt: string, latitude: string, longitude: string) {
  const stampHeight = Math.max(42, Math.round(width / 24));
  context.fillStyle = "rgba(2, 6, 23, 0.82)";
  context.fillRect(0, height - stampHeight, width, stampHeight);
  context.fillStyle = "#ffffff";
  context.font = `600 ${Math.max(14, Math.round(width / 75))}px Arial`;
  context.textBaseline = "middle";
  context.fillText(`${new Date(capturedAt).toLocaleString("en-IN")}  |  GPS ${latitude}, ${longitude}`, 14, height - stampHeight / 2, width - 28);
}

function makeCertificateRecord(survey: SurveyDraft, photos: PhotoDraft[], saved?: SiteSurveyRecord, draftId = "DRAFT"): SiteSurveyRecord {
  return {
    ...survey,
    id: saved?.id ?? draftId,
    createdAt: saved?.createdAt ?? new Date().toISOString(),
    updatedAt: saved?.updatedAt ?? new Date().toISOString(),
    photos: photos.map((photo) => ({
      id: photo.id,
      caption: photo.caption,
      capturedAt: photo.capturedAt,
      latitude: photo.latitude || survey.location.latitude,
      longitude: photo.longitude || survey.location.longitude,
      ...(photo.itemId ? { itemId: photo.itemId } : {}),
      ...(saved?.photos.find((item) => item.id === photo.id)?.url
        ? { url: saved.photos.find((item) => item.id === photo.id)?.url }
        : {}),
    })),
  };
}

async function stampedPhotoBlob(photo: PhotoDraft, latitude: string, longitude: string): Promise<Blob> {
  const image = new Image();
  image.src = photo.localUrl;
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("A selected photo could not be prepared for upload."));
  });
  const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The photo marking canvas is unavailable.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  photo.markings.forEach((marking) => drawMarking(context, marking, canvas.width, canvas.height));
  drawPhotoStamp(context, canvas.width, canvas.height, photo.capturedAt, latitude, longitude);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("A marked photo could not be encoded.")), "image/jpeg", 0.88);
  });
}

function blobDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("A marked photo could not be read."));
    reader.onerror = () => reject(new Error("A marked photo could not be read."));
    reader.readAsDataURL(blob);
  });
}

function errorFromResponse(data: unknown, fallback: string): string {
  return typeof data === "object" && data !== null && "error" in data && typeof data.error === "string" ? data.error : fallback;
}

export default function NewSiteSurveyPage() {
  const [survey, setSurvey] = useState<SurveyDraft>(blankSurvey);
  const [wizardStep, setWizardStep] = useState(1);
  const [selectedCoreCategory, setSelectedCoreCategory] = useState<SurveyItem["category"] | null>(null);
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [selfieFile, setSelfieFile] = useState<File | null>(null);
  const [aadhaarCardFile, setAadhaarCardFile] = useState<File | null>(null);
  const [activePhotoId, setActivePhotoId] = useState("");
  const [selectedMarkingId, setSelectedMarkingId] = useState("");
  const [markingTool, setMarkingTool] = useState<"box" | "arrow">("box");
  const [savedRecord, setSavedRecord] = useState<SiteSurveyRecord | null>(null);
  const [editingId, setEditingId] = useState("");
  const [draftSurveyId, setDraftSurveyId] = useState("");
  const [recentRecords, setRecentRecords] = useState<SiteSurveyRecord[]>([]);
  const [userName, setUserName] = useState("");
  const [userRole, setUserRole] = useState("");
  const [userPermissions, setUserPermissions] = useState<WorkerModuleId[]>([]);
  const [gpsStatus, setGpsStatus] = useState("");
  const [pageError, setPageError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [exportingId, setExportingId] = useState("");
  const [certUploadingId, setCertUploadingId] = useState("");
  const [loading, setLoading] = useState(true);
  const formRef = useRef<HTMLFormElement>(null);
  const draftSurveyIdRef = useRef("");
  const draftSurveyIdRequestRef = useRef<Promise<string> | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const photosRef = useRef<PhotoDraft[]>([]);
  const activePhoto = photos.find((photo) => photo.id === activePhotoId) ?? null;

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  const setSurveyValue = useCallback(<K extends keyof SurveyDraft,>(key: K, value: SurveyDraft[K]) => {
    setSurvey((current) => ({ ...current, [key]: value }));
    setSavedRecord(null);
    setMessage("");
  }, []);
  const startNewSurveySession = useCallback((): Promise<string> => {
    draftSurveyIdRef.current = "";
    draftSurveyIdRequestRef.current = null;
    setDraftSurveyId("");
    const request = (async () => {
      const response = await fetch("/api/site-survey/draft-id", { method: "POST" });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(errorFromResponse(result, "A unique survey ID could not be allocated."));
      if (typeof result !== "object" || result === null || !("surveyId" in result)
        || typeof result.surveyId !== "string" || !/^SUR-\d{4}-\d{4,}$/.test(result.surveyId)) {
        throw new Error("Survey ID service returned an invalid response.");
      }
      draftSurveyIdRef.current = result.surveyId;
      setDraftSurveyId(result.surveyId);
      return result.surveyId;
    })();
    draftSurveyIdRequestRef.current = request;
    void request.catch(() => {
      if (draftSurveyIdRequestRef.current === request) draftSurveyIdRequestRef.current = null;
    });
    return request;
  }, []);
  const ensureDraftSurveyId = useCallback(() => {
    if (draftSurveyIdRef.current) return Promise.resolve(draftSurveyIdRef.current);
    return draftSurveyIdRequestRef.current ?? startNewSurveySession();
  }, [startNewSurveySession]);

  const advanceStep = (nextStep: number) => {
    if (!formRef.current?.reportValidity()) return;
    setWizardStep(nextStep);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const goToStep = (step: number) => {
    setWizardStep(step);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [sessionResponse, surveysResponse] = await Promise.all([
          fetch("/api/auth", { cache: "no-store" }),
          fetch("/api/site-survey?includeArchived=1", { cache: "no-store" }),
          ensureDraftSurveyId(),
        ]);
        const [sessionData, surveysData]: [unknown, unknown] = await Promise.all([sessionResponse.json(), surveysResponse.json()]);
        if (!sessionResponse.ok) throw new Error(errorFromResponse(sessionData, "Your session could not be verified."));
        if (!surveysResponse.ok) throw new Error(errorFromResponse(surveysData, "Recent site surveys could not be loaded."));
        if (!Array.isArray(surveysData)) throw new Error("Site survey API returned an invalid response.");
        if (!active) return;
        if (typeof sessionData === "object" && sessionData !== null && "user" in sessionData) {
          const session = sessionData as SurveySession;
          setUserName(session.user?.name ?? "");
          setUserRole(session.user?.role ?? "");
          setUserPermissions(session.user?.permissions ?? []);
          if (session.user?.name) {
            setSurvey((current) => ({
              ...current,
              surveyor: { ...current.surveyor, name: current.surveyor.name || session.user?.name || "" },
            }));
          }
        }
        setRecentRecords(surveysData as SiteSurveyRecord[]);
      } catch (loadError) {
        if (active) setPageError(loadError instanceof Error ? loadError.message : "Site surveys could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [ensureDraftSurveyId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !activePhoto) return;
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) return;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      activePhoto.markings.forEach((marking) => drawMarking(context, marking, canvas.width, canvas.height));
      drawPhotoStamp(
        context,
        canvas.width,
        canvas.height,
        activePhoto.capturedAt,
        activePhoto.latitude || survey.location.latitude || "—",
        activePhoto.longitude || survey.location.longitude || "—",
      );
    };
    image.src = activePhoto.localUrl;
  }, [activePhoto, survey.location.latitude, survey.location.longitude]);

  useEffect(() => () => photosRef.current.forEach((photo) => {
    if (photo.localUrl.startsWith("blob:")) URL.revokeObjectURL(photo.localUrl);
  }), []);

  const locateAutomatically = () => {
    setGpsStatus("");
    setPageError("");
    if (!navigator.geolocation) {
      setSurvey((current) => ({ ...current, location: { ...current.location, mode: "manual" } }));
      setGpsStatus("Automatic location is unavailable in this browser. Enter coordinates manually.");
      return;
    }
    setGpsStatus("Requesting device location...");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setSurvey((current) => ({
          ...current,
          location: { mode: "auto", latitude: coords.latitude.toFixed(6), longitude: coords.longitude.toFixed(6) },
        }));
        setSavedRecord(null);
        setGpsStatus(`GPS location captured (±${Math.round(coords.accuracy)} m).`);
      },
      (error) => {
        setSurvey((current) => ({ ...current, location: { ...current.location, mode: "manual" } }));
        setGpsStatus(error.code === error.PERMISSION_DENIED
          ? "Location permission was denied. Enter GPS coordinates manually."
          : "Device location could not be read. Enter GPS coordinates manually.");
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  };

  const addPhotos = (event: ChangeEvent<HTMLInputElement>) => {
    setPageError("");
    const selected = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (photos.length + selected.length > 12) {
      setPageError("Attach up to 12 site photos.");
      return;
    }
    const invalid = selected.find((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size <= 0 || file.size > 8 * 1024 * 1024);
    if (invalid) {
      setPageError("Choose JPG, PNG, or WebP photos no larger than 8 MB each.");
      return;
    }
    const additions = selected.map((file): PhotoDraft => ({
      id: crypto.randomUUID(),
      localUrl: URL.createObjectURL(file),
      caption: file.name.replace(/\.[^.]+$/, ""),
      capturedAt: new Date().toISOString(),
      latitude: survey.location.latitude,
      longitude: survey.location.longitude,
      itemId: survey.items[0]?.id ?? "",
      markings: [],
    }));
    setPhotos((current) => [...current, ...additions]);
    if (!activePhotoId && additions[0]) setActivePhotoId(additions[0].id);
    setSavedRecord(null);
    setMessage("");
  };

  const updatePhoto = (id: string, updater: (photo: PhotoDraft) => PhotoDraft) => {
    setPhotos((current) => current.map((photo) => photo.id === id ? updater(photo) : photo));
    setSavedRecord(null);
    setMessage("");
  };

  const removePhoto = (photo: PhotoDraft) => {
    if (photo.localUrl.startsWith("blob:")) URL.revokeObjectURL(photo.localUrl);
    setPhotos((current) => current.filter((item) => item.id !== photo.id));
    setActivePhotoId((current) => current === photo.id ? (photos.find((item) => item.id !== photo.id)?.id ?? "") : current);
    setSavedRecord(null);
  };

  const onCanvasPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    startPointRef.current = {
      x: (event.clientX - bounds.left) / bounds.width,
      y: (event.clientY - bounds.top) / bounds.height,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onCanvasPointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    const start = startPointRef.current;
    const canvas = canvasRef.current;
    if (!start || !canvas || !activePhoto) return;
    const bounds = canvas.getBoundingClientRect();
    const end = {
      x: (event.clientX - bounds.left) / bounds.width,
      y: (event.clientY - bounds.top) / bounds.height,
    };
    const marking: Marking = {
    id: crypto.randomUUID(),
    kind: markingTool,
      x: start.x,
      y: start.y,
      width: end.x - start.x,
      height: end.y - start.y,
    };
    if (Math.abs(marking.width) + Math.abs(marking.height) < 0.006) {
      marking.width = Math.max(0.03, marking.width);
      marking.height = Math.max(0.03, marking.height);
    }
    updatePhoto(activePhoto.id, (photo) => ({ ...photo, markings: [...photo.markings, marking] }));
    setSelectedMarkingId(marking.id);
    startPointRef.current = null;
  };

  const exportRecord = async (
    record: SiteSurveyRecord,
    drafts?: PhotoDraft[],
    surveyorFiles?: { aadhaarCardFile: File | null; selfieFile: File | null },
  ) => {
    setExportingId(record.id);
    setPageError("");
    try {
      const dataUrls = drafts
        ? await Promise.all(drafts.map(async (photo) => blobDataUrl(await stampedPhotoBlob(
          photo,
          photo.latitude || survey.location.latitude,
          photo.longitude || survey.location.longitude,
        ))))
        : [];
      const surveyorPhotoDataUrls = {
        aadhaarCardPhoto: surveyorFiles?.aadhaarCardFile
          ? await blobDataUrl(surveyorFiles.aadhaarCardFile)
          : undefined,
        selfiePhoto: surveyorFiles?.selfieFile ? await blobDataUrl(surveyorFiles.selfieFile) : undefined,
      };
      await downloadSiteSurveyPdf(record, dataUrls, surveyorPhotoDataUrls);
    } catch (exportError) {
      setPageError(exportError instanceof Error ? exportError.message : "Site survey certificate could not be generated.");
    } finally {
      setExportingId("");
    }
  };

  const submitSurvey = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPageError("");
    setMessage("");
    if (!survey.location.latitude || !survey.location.longitude) {
      setPageError("Capture GPS automatically or enter both latitude and longitude before saving.");
      return;
    }
    if (survey.surveyor.aadhaarNumber && !hasAadhaarNumberFormat(survey.surveyor.aadhaarNumber)) {
      setPageError("Enter a valid 12-digit Aadhaar number.");
      setWizardStep(1);
      return;
    }
    setSaving(true);
    try {
      const metadata: SiteSurveyPhoto[] = photos.map((photo) => ({
        id: photo.id,
        caption: photo.caption,
        capturedAt: photo.capturedAt,
        latitude: photo.latitude || survey.location.latitude,
        longitude: photo.longitude || survey.location.longitude,
        ...(photo.itemId ? { itemId: photo.itemId } : {}),
      }));
      const surveyId = editingId || await ensureDraftSurveyId();
      const data = {
        ...survey,
        id: surveyId,
        surveyor: {
          ...survey.surveyor,
          aadhaarNumber: normalizeAadhaarNumber(survey.surveyor.aadhaarNumber ?? ""),
        },
        photos: metadata,
      };
      const formData = new FormData();
      formData.set("survey", JSON.stringify(data));
      if (selfieFile) formData.set("selfie", selfieFile);
      if (aadhaarCardFile) formData.set("aadhaar-card", aadhaarCardFile);
      if (!editingId) {
        for (const photo of photos) {
          const blob = await stampedPhotoBlob(photo, photo.latitude || survey.location.latitude, photo.longitude || survey.location.longitude);
          formData.set(`photo:${photo.id}`, new File([blob], `${photo.id}.jpg`, { type: "image/jpeg" }));
        }
      }
      const response = await fetch(editingId ? `/api/site-survey?id=${encodeURIComponent(editingId)}` : "/api/site-survey", {
        method: editingId ? "PATCH" : "POST",
        body: formData,
      });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(errorFromResponse(result, "Site survey could not be saved."));
      if (typeof result !== "object" || result === null || !("id" in result) || !("photos" in result)) {
        throw new Error("Site survey API returned an invalid saved record.");
      }
      const record = result as SiteSurveyRecord;
      setSavedRecord(record);
      setEditingId("");
      setSelfieFile(null);
      setAadhaarCardFile(null);
      setSurvey((current) => ({
        ...current,
        surveyor: {
          ...current.surveyor,
          aadhaarNumber: "",
          aadhaarCardPhoto: record.surveyor.aadhaarCardPhoto ?? null,
          selfiePhoto: record.surveyor.selfiePhoto ?? null,
        },
      }));
      setRecentRecords((current) => [record, ...current.filter((item) => item.id !== record.id)]);
      setMessage(`${editingId ? "Survey updated" : "Survey saved"} successfully${record.id ? ` · ${record.id}` : ""}. Export the certificate below.`);
    } catch (saveError) {
      setPageError(saveError instanceof Error ? saveError.message : "Site survey could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const editSurvey = (record: SiteSurveyRecord) => {
    setPageError("");
    setMessage("");
    setWizardStep(1);
    setSelectedCoreCategory(null);
    setSurvey({
      ...blankSurvey(),
      ...record,
      surveyor: record.surveyor ?? {
        name: record.createdBy?.name ?? "",
        companyName: "",
        address: "",
        contactNumber: "",
      },
      items: record.items ?? [],
    });
    setSelfieFile(null);
    setAadhaarCardFile(null);
    const nextPhotos = record.photos.map((photo): PhotoDraft => ({
      id: photo.id,
      localUrl: photo.url ?? "",
      caption: photo.caption,
      capturedAt: photo.capturedAt,
      latitude: photo.latitude,
      longitude: photo.longitude,
      itemId: photo.itemId ?? "",
      markings: [],
    }));
    setPhotos(nextPhotos);
    setActivePhotoId(nextPhotos[0]?.id ?? "");
    setSelectedMarkingId("");
    setSavedRecord(record);
    setEditingId(record.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const cancelEdit = () => {
    photosRef.current.forEach((photo) => {
      if (photo.localUrl.startsWith("blob:")) URL.revokeObjectURL(photo.localUrl);
    });
    setSurvey(blankSurvey());
    setPageError("");
    void startNewSurveySession().catch((error) => {
      setPageError(error instanceof Error ? error.message : "A unique survey ID could not be allocated.");
    });
    setSelfieFile(null);
    setAadhaarCardFile(null);
    setPhotos([]);
    setActivePhotoId("");
    setSelectedMarkingId("");
    setSavedRecord(null);
    setEditingId("");
    setMessage("");
    setWizardStep(1);
    setSelectedCoreCategory(null);
  };

  const archiveSurvey = async (record: SiteSurveyRecord) => {
    if (!window.confirm(`Archive the survey for ${record.branchName}? Its audit history and evidence will be retained.`)) return;
    setPageError("");
    try {
      const response = await fetch(`/api/site-survey?id=${encodeURIComponent(record.id)}`, { method: "DELETE" });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(errorFromResponse(result, "Site survey could not be archived."));
      setRecentRecords((current) => current.map((item) => item.id === record.id
        ? { ...item, archivedAt: new Date().toISOString() }
        : item));
      if (editingId === record.id) cancelEdit();
      setMessage("Survey archived. Its audit history and evidence have been retained.");
    } catch (archiveError) {
      setPageError(archiveError instanceof Error ? archiveError.message : "Site survey could not be archived.");
    }
  };

  const deleteSurvey = async (record: SiteSurveyRecord) => {
    if (!window.confirm(`Permanently delete the survey for ${record.branchName}, including its photos and signed copies? This cannot be undone.`)) return;
    setPageError("");
    try {
      const response = await fetch(`/api/site-survey?id=${encodeURIComponent(record.id)}&permanent=1`, { method: "DELETE" });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(errorFromResponse(result, "Site survey could not be permanently deleted."));
      setRecentRecords((current) => current.filter((item) => item.id !== record.id));
      if (savedRecord?.id === record.id) setSavedRecord(null);
      if (editingId === record.id) cancelEdit();
      setMessage("Survey and its stored files were permanently deleted.");
    } catch (deleteError) {
      setPageError(deleteError instanceof Error ? deleteError.message : "Site survey could not be permanently deleted.");
    }
  };

  const currentSurveyId = editingId || savedRecord?.id || draftSurveyId;
  const recordForCertificate = makeCertificateRecord(survey, photos, savedRecord ?? undefined, currentSurveyId || "DRAFT");

  const uploadSignedCertificate = async (record: SiteSurveyRecord, file: File) => {
    setPageError("");
    if (!["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size <= 0 || file.size > 12 * 1024 * 1024) {
      setPageError("Signed certificate must be a PDF, JPG, PNG, or WebP file no larger than 12 MB.");
      return;
    }
    setCertUploadingId(record.id);
    try {
      const formData = new FormData();
      formData.set("certificate", file);
      const response = await fetch(`/api/site-survey?id=${encodeURIComponent(record.id)}`, { method: "PUT", body: formData });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(errorFromResponse(result, "Signed certificate could not be uploaded."));
      if (typeof result !== "object" || result === null || !("signedCertificate" in result)) {
        throw new Error("Site survey API returned an invalid certificate response.");
      }
      const updated = result as SiteSurveyRecord;
      setRecentRecords((current) => current.map((item) => item.id === updated.id ? updated : item));
      setSavedRecord((current) => current?.id === updated.id ? updated : current);
      setMessage("Signed and sealed certificate uploaded and linked to the survey.");
    } catch (uploadError) {
      setPageError(uploadError instanceof Error ? uploadError.message : "Signed certificate could not be uploaded.");
    } finally {
      setCertUploadingId("");
    }
  };

  return (
    <main className="min-h-screen bg-[#070b12] text-slate-100">
      <header className="border-b border-slate-800 bg-slate-950/90">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <Link href={userRole === "worker" && !userPermissions.includes("installations") ? "/worker" : "/installations"} aria-label="Back to field portal" className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 text-slate-300 transition hover:bg-slate-800">←</Link>
            <div><p className="text-[10px] font-bold uppercase tracking-[0.24em] text-emerald-300">Indian Art ERP · Field Module</p><p className="mt-1 text-xs text-slate-500">{userName ? `Field session · ${userName}` : "Digital field operations"}</p></div>
          </div>
          {(userRole !== "worker" || userPermissions.includes("installations")) && <Link href="/installations" className="text-sm font-semibold text-slate-300 hover:text-white">Installations register <span aria-hidden="true">↗</span></Link>}
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10">
        <div className="mb-8 grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/5 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-emerald-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Stage 01 · Site Survey & Rekky</p>
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">Digital field survey</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">Capture branch measurements, infrastructure checks, and marked GPS-stamped site photos in one field-ready record.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-emerald-400/30 bg-emerald-400/5 px-4 py-3">
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">Unique Survey ID</p>
              <p className="mt-1 break-all font-mono text-xs font-bold tracking-wide text-white sm:text-sm" aria-live="polite">
                {currentSurveyId || "Generating..."}
              </p>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-400/10 text-lg text-emerald-300">◎</span>
              <div><p className="text-xs font-bold uppercase tracking-wider text-slate-500">Survey date</p><p className="mt-1 text-sm font-semibold text-white">{survey.surveyDate || "Select a date"}</p></div>
            </div>
          </div>
        </div>

        {pageError && <div role="alert" className="mb-5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{pageError}</div>}
        {message && <div role="status" className="mb-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}

        <div className="mb-5 grid grid-cols-5 gap-2" aria-label="Survey progress">
          {["Surveyor", "Branch", "Core survey", "Photos", "Summary"].map((label, index) => (
            <div key={label} className={`rounded-lg px-2 py-2 text-center text-[10px] font-semibold sm:text-xs ${wizardStep === index + 1 ? "bg-emerald-400 text-slate-950" : wizardStep > index + 1 ? "bg-emerald-400/15 text-emerald-200" : "bg-slate-900 text-slate-500"}`}>
              <span className="block font-mono">{`0${index + 1}`}</span><span>{label}</span>
            </div>
          ))}
        </div>

        <form ref={formRef} onSubmit={submitSurvey} className="space-y-5">
          {wizardStep === 1 && <>
          <Section number="01" title="Surveyor personal details" description="Record the surveyor and firm responsible for this site visit.">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="SURVEYOR NAME *"><input className={inputClass} required maxLength={120} value={survey.surveyor.name} onChange={(event) => {
                setSurvey((current) => ({ ...current, surveyor: { ...current.surveyor, name: event.target.value } }));
                setSavedRecord(null);
              }} placeholder="Full name" /></Field>
              <Field label="COMPANY / FIRM NAME"><input className={inputClass} maxLength={200} value={survey.surveyor.companyName} onChange={(event) => {
                setSurvey((current) => ({ ...current, surveyor: { ...current.surveyor, companyName: event.target.value } }));
                setSavedRecord(null);
              }} placeholder="Company or firm" /></Field>
              <Field label="CONTACT NUMBER *"><input className={inputClass} type="tel" required maxLength={40} value={survey.surveyor.contactNumber} onChange={(event) => {
                setSurvey((current) => ({ ...current, surveyor: { ...current.surveyor, contactNumber: event.target.value } }));
                setSavedRecord(null);
              }} placeholder="+91 98765 43210" /></Field>
              <Field label="AADHAAR NUMBER"><input className={inputClass} type="text" inputMode="numeric" autoComplete="off" maxLength={14} pattern="[0-9]{4}( [0-9]{4}){2}" value={formatAadhaarNumber(survey.surveyor.aadhaarNumber ?? "")} onChange={(event) => {
                setSurvey((current) => ({ ...current, surveyor: { ...current.surveyor, aadhaarNumber: normalizeAadhaarNumber(event.target.value) } }));
                setSavedRecord(null);
              }} placeholder="Enter 12-digit number" aria-describedby="aadhaar-help" />
                <span id="aadhaar-help" className="mt-1 block text-[11px] font-normal text-slate-500">12 digits. On edits, leave blank to keep the saved number.</span>
              </Field>
              <div className={labelClass}>
                <span>AADHAAR CARD PHOTO</span>
                <input className="mt-2 block w-full text-sm text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-400/10 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-emerald-200" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  event.target.value = "";
                  if (!file) return;
                  if (!["image/jpeg", "image/png"].includes(file.type) || file.size <= 0 || file.size > 8 * 1024 * 1024) {
                    setAadhaarCardFile(null);
                    setPageError("Choose a JPG or PNG Aadhaar card photo no larger than 8 MB.");
                    return;
                  }
                  setAadhaarCardFile(file);
                  setSavedRecord(null);
                  setPageError("");
                }} />
                <span className="mt-1 block text-[11px] font-normal text-slate-500">JPG or PNG, up to 8 MB. Stored in private survey media.</span>
                {aadhaarCardFile && <div className="mt-1 flex items-center gap-2 text-[11px] font-normal text-emerald-200">
                  <span className="min-w-0 flex-1 truncate">{aadhaarCardFile.name} selected</span>
                  <button type="button" className="shrink-0 font-semibold text-slate-300 hover:text-white" onClick={() => setAadhaarCardFile(null)}>Clear selection</button>
                </div>}
                {!aadhaarCardFile && survey.surveyor.aadhaarCardPhoto && <div className="mt-2 flex items-center gap-3 text-[11px] font-normal">
                  <a className="min-w-0 flex-1 truncate text-emerald-200 underline underline-offset-2" href={`${survey.surveyor.aadhaarCardPhoto.url}?download=1`}>Download saved Aadhaar card photo</a>
                  <button type="button" className="shrink-0 font-semibold text-rose-300 hover:text-rose-200" onClick={() => {
                    setSurvey((current) => ({ ...current, surveyor: { ...current.surveyor, aadhaarCardPhoto: null } }));
                    setSavedRecord(null);
                  }}>Remove</button>
                </div>}
              </div>
              <div className={labelClass}>
                <span>SURVEYOR SELFIE PHOTO</span>
                <input className="mt-2 block w-full text-sm text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-400/10 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-emerald-200" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" capture="user" onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  if (file && (!["image/jpeg", "image/png"].includes(file.type) || file.size <= 0 || file.size > 8 * 1024 * 1024)) {
                    setPageError("Choose a JPG or PNG selfie no larger than 8 MB.");
                    event.target.value = "";
                    return;
                  }
                  setSelfieFile(file);
                  setSavedRecord(null);
                  setPageError("");
                }} />
                <span className="mt-1 block text-[11px] font-normal text-slate-500">JPG or PNG, up to 8 MB. On mobile, choose the front camera to capture a live selfie.</span>
                {selfieFile && <span className="mt-1 block text-[11px] font-normal text-emerald-200">{selfieFile.name} selected</span>}
                {!selfieFile && survey.surveyor.selfiePhoto && <div className="mt-2 flex items-center gap-3">
                  <NextImage src={survey.surveyor.selfiePhoto.url} alt="Saved surveyor selfie" width={56} height={56} unoptimized className="h-14 w-14 rounded-lg border border-slate-700 object-cover" />
                  <span className="min-w-0 flex-1 truncate text-[11px] font-normal text-slate-400">{survey.surveyor.selfiePhoto.fileName}</span>
                  <button type="button" className="text-[11px] font-semibold text-rose-300 hover:text-rose-200" onClick={() => {
                    setSurvey((current) => ({ ...current, surveyor: { ...current.surveyor, selfiePhoto: null } }));
                    setSavedRecord(null);
                  }}>Remove</button>
                </div>}
              </div>
              <Field label="ADDRESS" wide><textarea className={inputClass} rows={2} maxLength={500} value={survey.surveyor.address} onChange={(event) => {
                setSurvey((current) => ({ ...current, surveyor: { ...current.surveyor, address: event.target.value } }));
                setSavedRecord(null);
              }} placeholder="Surveyor / firm address" /></Field>
            </div>
          </Section>
          </>}

          {wizardStep === 2 && <>
          <Section number="02" title="Branch & site details" description="Identify the client, branch, on-site contact, and precise field location.">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="BANK / CLIENT NAME *"><input className={inputClass} required maxLength={200} value={survey.bankClientName} onChange={(event) => setSurveyValue("bankClientName", event.target.value)} placeholder="e.g. Canara Bank" /></Field>
              <Field label="BRANCH NAME *"><input className={inputClass} required maxLength={200} value={survey.branchName} onChange={(event) => setSurveyValue("branchName", event.target.value)} placeholder="e.g. MG Road Branch" /></Field>
              <Field label="BRANCH CODE"><input className={inputClass} maxLength={80} value={survey.branchCode} onChange={(event) => setSurveyValue("branchCode", event.target.value)} placeholder="Branch / IFSC code" /></Field>
              <Field label="SURVEY DATE"><input className={inputClass} type="date" required value={survey.surveyDate} onChange={(event) => setSurveyValue("surveyDate", event.target.value)} /></Field>
              <Field label="SITE INCHARGE NAME *"><input className={inputClass} required maxLength={120} value={survey.siteIncharge.name} onChange={(event) => {
                setSurvey((current) => ({ ...current, siteIncharge: { ...current.siteIncharge, name: event.target.value } }));
                setSavedRecord(null);
              }} placeholder="Contact person at site" /></Field>
              <Field label="CONTACT PHONE *"><input className={inputClass} type="tel" required maxLength={40} value={survey.siteIncharge.phone} onChange={(event) => {
                setSurvey((current) => ({ ...current, siteIncharge: { ...current.siteIncharge, phone: event.target.value } }));
                setSavedRecord(null);
              }} placeholder="+91 98765 43210" /></Field>
              <Field label="CONTACT EMAIL"><input className={inputClass} type="email" maxLength={160} value={survey.siteIncharge.email} onChange={(event) => {
                setSurvey((current) => ({ ...current, siteIncharge: { ...current.siteIncharge, email: event.target.value } }));
                setSavedRecord(null);
              }} placeholder="name@organization.in" /></Field>
            </div>
            <div className="mt-6 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="text-xs font-bold uppercase tracking-wider text-slate-300">GPS survey point *</p><p className="mt-1 text-xs text-slate-500">Coordinates are stored with the survey and stamped onto each site photo.</p></div>
                <div className="flex gap-2">
                  <button type="button" className={`${buttonClass} ${survey.location.mode === "auto" ? "border-emerald-400/50 text-emerald-200" : ""}`} onClick={locateAutomatically}>◎ Use device GPS</button>
                  <button type="button" className={`${buttonClass} ${survey.location.mode === "manual" ? "border-emerald-400/50 text-emerald-200" : ""}`} onClick={() => {
                    setSurvey((current) => ({ ...current, location: { ...current.location, mode: "manual" } }));
                    setSavedRecord(null);
                    setGpsStatus("Manual GPS entry selected.");
                  }}>Enter manually</button>
                </div>
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="LATITUDE"><input className={inputClass} type="number" step="any" min="-90" max="90" required value={survey.location.latitude} onChange={(event) => {
                  setSurvey((current) => ({ ...current, location: { ...current.location, mode: "manual", latitude: event.target.value } }));
                  setSavedRecord(null);
                }} placeholder="e.g. 20.2961" /></Field>
                <Field label="LONGITUDE"><input className={inputClass} type="number" step="any" min="-180" max="180" required value={survey.location.longitude} onChange={(event) => {
                  setSurvey((current) => ({ ...current, location: { ...current.location, mode: "manual", longitude: event.target.value } }));
                  setSavedRecord(null);
                }} placeholder="e.g. 85.8245" /></Field>
              </div>
              {gpsStatus && <p aria-live="polite" className="mt-3 text-xs text-emerald-300">{gpsStatus}</p>}
            </div>
          </Section>
          </>}

          {wizardStep === 3 && <section className="rounded-2xl border border-slate-800 bg-slate-900/65 p-5 shadow-xl shadow-black/10 sm:p-7">
            <div className="mb-6">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-300">Step 03 · Core hub</p>
              <h2 className="mt-1 text-lg font-bold text-white">{selectedCoreCategory ? "Core survey details" : "Choose a survey section"}</h2>
              <p className="mt-1 text-sm text-slate-400">{selectedCoreCategory ? "Complete this category, then continue directly to photo measurement. You can return to this hub to add another category." : "Select a category to enter its measurements and site requirements."}</p>
              {selectedCoreCategory && <button type="button" onClick={() => setSelectedCoreCategory(null)} className="mt-3 text-xs font-semibold text-emerald-300 underline underline-offset-2">Change survey section</button>}
            </div>
            {!selectedCoreCategory && <div className="grid gap-4 md:grid-cols-3">
              {([
                { category: "gsb", title: "GSB Signboards", description: "Sizes, condition, mounting, and site readiness", icon: "▰" },
                { category: "branding", title: "Branch Branding", description: "Branding dimensions, materials, and installation", icon: "▧" },
                { category: "screen", title: "Digital Screens", description: "Display measurements, placement, and infrastructure", icon: "▣" },
              ] as const).map((option) => (
                <button key={option.category} type="button" onClick={() => setSelectedCoreCategory(option.category)} className="rounded-xl border border-slate-700 bg-slate-950/60 p-5 text-left transition hover:border-emerald-400/60 hover:bg-slate-950">
                  <span className="text-2xl text-emerald-300">{option.icon}</span>
                  <span className="mt-3 block font-bold text-white">{option.title}</span>
                  <span className="mt-1 block text-xs leading-5 text-slate-400">{option.description}</span>
                  <span className="mt-4 block text-xs font-semibold text-emerald-300">Open section →</span>
                </button>
              ))}
            </div>}
            {selectedCoreCategory && ([
              { category: "gsb", title: "GSB Signboards", description: "Add signboard measurements and requirements." },
              { category: "branding", title: "Branch Branding", description: "Add branding measurements and requirements." },
              { category: "screen", title: "Digital Screens", description: "Add screen measurements and requirements." },
            ] as const).filter((option) => option.category === selectedCoreCategory).map((option) => {
              const category = option.category;
              const items = survey.items.filter((item) => item.category === category);
              return (
                <Section key={category} number={category === "gsb" ? "03" : category === "branding" ? "04" : "05"} title={option.title} description={option.description}>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div><h3 className="font-bold text-white">{option.title}</h3><p className="text-xs text-slate-500">{items.length} item{items.length === 1 ? "" : "s"}</p></div>
                    <button type="button" className={buttonClass} onClick={() => setSurveyValue("items", [...survey.items, newSurveyItem(category, `${option.title} ${items.length + 1}`)])}>＋ Add item</button>
                  </div>
                  <div className="space-y-3">
                    {items.map((item, index) => (
                      <article key={item.id} className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-bold uppercase tracking-wider text-emerald-200">{option.title} · {index + 1}</p>
                          <div className="flex gap-2">
                            <button type="button" className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800" onClick={() => {
                              const duplicate = { ...item, id: crypto.randomUUID(), label: `${item.label} copy` } as SurveyItem;
                              const indexOfItem = survey.items.findIndex((entry) => entry.id === item.id);
                              const next = [...survey.items];
                              next.splice(indexOfItem + 1, 0, duplicate);
                              setSurveyValue("items", next);
                            }}>Duplicate</button>
                            <button type="button" className="rounded-lg border border-rose-900/60 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-950/50" onClick={() => {
                              setSurveyValue("items", survey.items.filter((entry) => entry.id !== item.id));
                              setPhotos((current) => current.map((photo) => photo.itemId === item.id ? { ...photo, itemId: "" } : photo));
                            }}>Delete</button>
                          </div>
                        </div>
                        <SurveyItemFields item={item} onChange={(updated) => setSurveyValue("items", survey.items.map((entry) => entry.id === item.id ? updated : entry))} />
                      </article>
                    ))}
                    {items.length === 0 && <p className="rounded-xl border border-dashed border-slate-800 p-4 text-sm text-slate-500">No {option.title.toLowerCase()} added yet.</p>}
                  </div>
                </Section>
              );
            })}
          </section>}

          {wizardStep === 4 && <>
          <Section number="06" title="Smart photo measurement & marking" description="Capture or upload site photos, draw measurement boxes or arrows, and stamp GPS plus capture time.">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-400">JPG, PNG, or WebP · up to 12 photos · 8 MB each</p>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-emerald-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-300">
                <span aria-hidden="true">＋</span> {photos.length ? "More Photos Upload" : "Upload Site Photos / Open Camera"}
                <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple onChange={addPhotos} />
              </label>
            </div>
            {photos.length === 0
              ? <div className="mt-4 rounded-xl border border-dashed border-slate-700 bg-slate-950/40 px-4 py-10 text-center">
                <p className="text-2xl text-slate-600">▧</p><p className="mt-2 text-sm font-semibold text-slate-300">No site photos added yet</p><p className="mt-1 text-xs text-slate-500">Use the camera on a mobile device or choose photos from your device.</p>
              </div>
              : <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_250px]">
                <div className="min-w-0">
                  {activePhoto && <>
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <button type="button" className={`${buttonClass} ${markingTool === "box" ? "border-rose-400/50 text-rose-200" : ""}`} onClick={() => setMarkingTool("box")}>▢ Draw box</button>
                      <button type="button" className={`${buttonClass} ${markingTool === "arrow" ? "border-rose-400/50 text-rose-200" : ""}`} onClick={() => setMarkingTool("arrow")}>↗ Draw arrow</button>
                      <button type="button" className={buttonClass} onClick={() => updatePhoto(activePhoto.id, (photo) => ({ ...photo, markings: [] }))}>Clear marks</button>
                    </div>
                    <div className="overflow-hidden rounded-xl border border-slate-700 bg-black">
                      <canvas
                        ref={canvasRef}
                        onPointerDown={onCanvasPointerDown}
                        onPointerUp={onCanvasPointerUp}
                        className="block max-h-[520px] w-full touch-none object-contain"
                        aria-label="Photo marking canvas. Drag to draw a box or arrow."
                      />
                    </div>
                    <p className="mt-2 text-xs text-slate-500">Drag on the image to place the selected marking. GPS and time are stamped into the saved photo.</p>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <input className={inputClass} aria-label="Photo caption" maxLength={200} value={activePhoto.caption} onChange={(event) => updatePhoto(activePhoto.id, (photo) => ({ ...photo, caption: event.target.value }))} placeholder="Photo caption / measurement note" />
                      <select aria-label="Link photo to survey item" className={inputClass} value={activePhoto.itemId} onChange={(event) => updatePhoto(activePhoto.id, (photo) => ({ ...photo, itemId: event.target.value }))}>
                        <option value="">Not linked to an item</option>
                        {survey.items.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                      </select>
                    </div>
                    <div className="mt-3 flex justify-end"><button type="button" className={`${buttonClass} text-rose-300`} onClick={() => removePhoto(activePhoto)}>Remove photo</button></div>
                    {activePhoto.markings.length > 0 && <div className="mt-4 space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Resize field markings</p>
                      {activePhoto.markings.map((marking, index) => <div key={marking.id} className={`grid gap-3 rounded-lg border p-3 sm:grid-cols-[100px_1fr_1fr_auto] sm:items-center ${selectedMarkingId === marking.id ? "border-emerald-500/50" : "border-slate-800"}`}>
                        <button type="button" className="text-left text-xs font-semibold text-slate-300" onClick={() => setSelectedMarkingId(marking.id)}>{marking.kind === "box" ? "Box" : "Arrow"} {index + 1}</button>
                        <label className="text-xs text-slate-400">Width {Math.round(Math.abs(marking.width) * 100)}%
                          <input aria-label={`Resize marking ${index + 1} width`} type="range" min="0.01" max="1" step="0.005" value={Math.max(0.01, Math.abs(marking.width))} onChange={(event) => {
                            const width = Number(event.target.value) * (marking.width < 0 ? -1 : 1);
                            updatePhoto(activePhoto.id, (photo) => ({ ...photo, markings: photo.markings.map((item) => item.id === marking.id ? { ...item, width } : item) }));
                          }} className="mt-2 block w-full accent-emerald-400" />
                        </label>
                        <label className="text-xs text-slate-400">Height {Math.round(Math.abs(marking.height) * 100)}%
                          <input aria-label={`Resize marking ${index + 1} height`} type="range" min="0.01" max="1" step="0.005" value={Math.max(0.01, Math.abs(marking.height))} onChange={(event) => {
                            const height = Number(event.target.value) * (marking.height < 0 ? -1 : 1);
                            updatePhoto(activePhoto.id, (photo) => ({ ...photo, markings: photo.markings.map((item) => item.id === marking.id ? { ...item, height } : item) }));
                          }} className="mt-2 block w-full accent-emerald-400" />
                        </label>
                        <button type="button" aria-label={`Delete marking ${index + 1}`} className="text-xs font-semibold text-rose-300" onClick={() => {
                          updatePhoto(activePhoto.id, (photo) => ({ ...photo, markings: photo.markings.filter((item) => item.id !== marking.id) }));
                          if (selectedMarkingId === marking.id) setSelectedMarkingId("");
                        }}>Remove</button>
                      </div>)}
                    </div>}
                    <p className="mt-2 text-xs text-slate-500">Captured {new Date(activePhoto.capturedAt).toLocaleString()} · GPS {activePhoto.latitude || survey.location.latitude || "—"}, {activePhoto.longitude || survey.location.longitude || "—"}</p>
                  </>}
                </div>
                <div className="flex gap-3 overflow-x-auto lg:block lg:space-y-3 lg:overflow-visible">
                  {photos.map((photo, index) => (
                    <button type="button" key={photo.id} onClick={() => {
                      setActivePhotoId(photo.id);
                      setSelectedMarkingId(photo.markings[0]?.id ?? "");
                    }} className={`w-32 shrink-0 overflow-hidden rounded-xl border text-left transition lg:w-full ${activePhotoId === photo.id ? "border-emerald-400 ring-2 ring-emerald-400/15" : "border-slate-800 hover:border-slate-600"}`}>
                      <NextImage src={photo.localUrl} alt={photo.caption || `Survey photo ${index + 1}`} width={320} height={180} unoptimized className="h-20 w-full object-cover lg:h-28" />
                      <span className="block truncate px-2.5 py-2 text-xs text-slate-300">{photo.caption || `Survey photo ${index + 1}`}</span>
                    </button>
                  ))}
                </div>
              </div>}
          </Section>
          </>}

          {wizardStep === 5 && <>
          <Section number="07" title="Survey summary & certificate" description="Review and save the survey certificate; saved records can be exported from the register.">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryItem label="Surveyor" value={`${survey.surveyor.name || "Name"} · ${survey.surveyor.companyName || "Firm not set"}`} />
              <SummaryItem label="Aadhaar card photo" value={aadhaarCardFile?.name ?? survey.surveyor.aadhaarCardPhoto?.fileName ?? "Not attached"} />
              <SummaryItem label="Surveyor selfie" value={selfieFile?.name ?? survey.surveyor.selfiePhoto?.fileName ?? "Not attached"} />
              <SummaryItem label="Client / branch" value={`${survey.bankClientName || "Client"} · ${survey.branchName || "Branch"}`} />
              <SummaryItem label="GPS point" value={survey.location.latitude && survey.location.longitude ? `${survey.location.latitude}, ${survey.location.longitude}` : "Not captured"} />
              <SummaryItem label="GSB signboards" value={survey.items.filter((item) => item.category === "gsb").map((item) => {
                const availableSize = formatGsbAvailableSize(item.width, item.height, item.unit)
                  || (!item.width.trim() && !item.height.trim() ? item.availableSize : "");
                const scaffolding = item.scaffoldingRequired
                  ? `Scaffolding ${item.scaffoldingSize || "size not recorded"}`
                  : "No scaffolding";
                return `${item.label}: ${item.condition}, Available ${availableSize || "not entered"}, Maximum ${item.maximumPossibleSize || "not entered"}, ${scaffolding}`;
              }).join(" · ") || "None added"} />
              <SummaryItem label="Branch branding" value={survey.items.filter((item) => item.category === "branding").map((item) => `${item.label}: ${item.width || "—"} × ${item.height || "—"} ${item.unit}, ${item.material}`).join(" · ") || "None added"} />
              <SummaryItem label="Digital screens" value={survey.items.filter((item) => item.category === "screen").map((item) => `${item.label}: ${item.condition}, ${item.screenType}`).join(" · ") || "None added"} />
              <SummaryItem label="Survey items" value={`${survey.items.length} measured items`} />
              <SummaryItem label="Marked site photos" value={`${photos.length} attached`} />
              <SummaryItem label="Survey date" value={survey.surveyDate} />
            </div>
            <div className="mt-5 flex flex-wrap gap-3 border-t border-slate-800 pt-5">
              {editingId && <button type="button" className={buttonClass} onClick={cancelEdit}>Cancel edit</button>}
              <button type="button" disabled={Boolean(exportingId)} onClick={() => void exportRecord(
                recordForCertificate,
                savedRecord ? undefined : photos,
                { aadhaarCardFile, selfieFile },
              )} className={buttonClass}>
                {exportingId === recordForCertificate.id ? "Preparing certificate..." : savedRecord ? "One-click PDF export" : "Preview / export certificate"}
              </button>
              {savedRecord && userRole === "admin" && <label className={`${buttonClass} cursor-pointer text-center`}>
                {certUploadingId === savedRecord.id ? "Uploading..." : savedRecord.signedCertificate ? "Replace signed copy" : "Upload signed copy"}
                <input className="sr-only" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={Boolean(certUploadingId)} onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void uploadSignedCertificate(savedRecord, file);
                }} />
              </label>}
            </div>
          </Section>
          </>}
          <WorkflowNavigation
            theme="dark"
            backDisabled={wizardStep === 1}
            onBack={() => {
              if (wizardStep === 2) goToStep(1);
              else if (wizardStep === 3) goToStep(2);
              else if (wizardStep === 4) goToStep(3);
              else if (wizardStep === 5) goToStep(4);
            }}
            nextLabel={
              wizardStep === 1 ? "Next: Branch details" :
              wizardStep === 2 ? "Next: Core survey" :
              wizardStep === 3 ? "Next: Photos" :
              wizardStep === 4 ? "Next: Summary" :
              saving ? "Saving survey..." : editingId ? "Save survey changes" : "Save site survey"
            }
            nextDisabled={wizardStep === 3 && !selectedCoreCategory || wizardStep === 5 && (saving || loading)}
            nextType={wizardStep === 5 ? "submit" : "button"}
            onNext={() => {
              if (wizardStep === 1) advanceStep(2);
              else if (wizardStep === 2) advanceStep(3);
              else if (wizardStep === 3) advanceStep(4);
              else if (wizardStep === 4) advanceStep(5);
            }}
          />
        </form>

        <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900/50 p-5 sm:p-7">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">PDF archive</p><h2 className="mt-1 text-lg font-bold text-white">Survey Register &amp; Archived PDFs</h2><p className="mt-1 text-xs text-slate-500">View or export generated survey certificates for saved records.</p></div>
            <span className="text-xs text-slate-500">{loading ? "Loading records..." : `${recentRecords.length} saved`}</span>
          </div>
          {recentRecords.length === 0
            ? <p className="mt-5 rounded-xl border border-dashed border-slate-800 p-5 text-sm text-slate-500">{loading ? "Loading your survey register..." : "Saved surveys will appear here."}</p>
            : <div className="mt-4 divide-y divide-slate-800">
              {recentRecords.map((record) => (
                <div key={record.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div><p className="font-semibold text-slate-100">{record.bankClientName} · {record.branchName} {record.archivedAt && <span className="ml-2 rounded-full bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-400">ARCHIVED</span>}</p><p className="mt-1 break-all font-mono text-xs text-slate-500">{record.surveyDate} · {record.photos.length} photo{record.photos.length === 1 ? "" : "s"} · {record.id}</p></div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!record.archivedAt && (userRole === "admin" || userRole === "worker") && <>
                      <button type="button" onClick={() => editSurvey(record)} className={buttonClass}>Edit</button>
                      <button type="button" onClick={() => void archiveSurvey(record)} className={`${buttonClass} text-rose-300`}>Archive</button>
                    </>}
                    {record.signedCertificate && <a href={record.signedCertificate.url} target="_blank" rel="noreferrer" className="text-xs font-semibold text-emerald-300 underline">Signed copy</a>}
                    {record.archivedPdfUrl && <>
                      <a href={record.archivedPdfUrl} target="_blank" rel="noreferrer" className="text-xs font-semibold text-emerald-300 underline">View PDF</a>
                    </>}
                    {(record.auditHistory ?? []).some((event) => event.evidenceUrl) && <details className="relative text-xs">
                      <summary className="cursor-pointer font-semibold text-slate-300 underline">Certificate history</summary>
                      <div className="absolute right-0 z-10 mt-2 min-w-64 rounded-xl border border-slate-700 bg-slate-950 p-3 shadow-xl">
                        {(record.auditHistory ?? []).filter((event) => event.evidenceUrl).map((event) => <a key={`${event.at}-${event.evidenceUrl}`} href={event.evidenceUrl} target="_blank" rel="noreferrer" className="block py-1 text-emerald-300 underline">{event.actorName} · {new Date(event.at).toLocaleString("en-IN")}</a>)}
                      </div>
                    </details>}
                    {userRole === "admin" && <label className={`${buttonClass} cursor-pointer text-center`}>
                      {certUploadingId === record.id ? "Uploading..." : record.signedCertificate ? "Replace signed copy" : "Upload signed copy"}
                      <input className="sr-only" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={Boolean(certUploadingId)} onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = "";
                        if (file) void uploadSignedCertificate(record, file);
                      }} />
                    </label>}
                    <button type="button" disabled={Boolean(exportingId)} onClick={() => void exportRecord(record)} className={buttonClass}>{exportingId === record.id ? "Preparing..." : "One-click PDF export"}</button>
                    {userRole === "admin" && <button type="button" onClick={() => void deleteSurvey(record)} className={`${buttonClass} text-rose-300`}>Delete</button>}
                  </div>
                </div>
              ))}
            </div>}
        </section>
        <p className="mt-6 text-center text-xs text-slate-600">Survey records and photo evidence are stored in the ERP field archive.</p>
      </div>
    </main>
  );
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p><p className="mt-1.5 text-sm font-semibold text-slate-200">{value}</p></div>;
}
