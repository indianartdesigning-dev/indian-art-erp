import { NextResponse } from "next/server";
import { isSameOriginRequest, sessionFromRequest } from "@/lib/installation-auth";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { workerModuleAccessError } from "@/lib/worker-access";
import type { SiteSurveyRecord } from "@/lib/types/site-survey";

type SurveyIdSequence = { year: number; lastSerial: number };

export async function POST(request: Request) {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in to start a site survey." }, { status: 401 });
  if (session.role === "gsb_worker") {
    return NextResponse.json({ error: "GSB workers cannot create site surveys." }, { status: 403 });
  }
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(request, "site-survey");
    if (accessError) return accessError;
  }
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Survey sessions must be started from this application." }, { status: 403 });
  }

  try {
    const year = new Date().getFullYear();
    const prefix = `SUR-${year}-`;
    const surveys = readRecords<Pick<SiteSurveyRecord, "id">>("site-surveys.json");
    const sequences = readRecords<SurveyIdSequence>("site-survey-id-sequences.json");
    const highestSavedSerial = surveys.reduce((highest, survey) => {
      const match = new RegExp(`^${prefix}(\\d+)$`, "i").exec(survey.id);
      return match ? Math.max(highest, Number(match[1])) : highest;
    }, 0);
    const previousSequence = sequences.find((sequence) => sequence.year === year);
    if (previousSequence && (!Number.isSafeInteger(previousSequence.lastSerial) || previousSequence.lastSerial < 0)) {
      throw new Error("The survey ID sequence store contains an invalid counter.");
    }
    const serial = Math.max(highestSavedSerial, previousSequence?.lastSerial ?? 0) + 1;
    if (!Number.isSafeInteger(serial)) throw new Error("The survey ID sequence has been exhausted.");
    const surveyId = `${prefix}${String(serial).padStart(4, "0")}`;
    const updatedSequences = sequences.filter((sequence) => sequence.year !== year);
    updatedSequences.push({ year, lastSerial: serial });
    writeRecords("site-survey-id-sequences.json", updatedSequences);
    return NextResponse.json({ surveyId }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Site survey ID allocation error:", error);
    return NextResponse.json({ error: "A unique survey ID could not be allocated." }, { status: 500 });
  }
}
