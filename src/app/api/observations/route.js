/**
 * Observation submission endpoint.
 *
 * The single entry point for field submissions, used by the online form and by
 * the offline queue alike. It delegates to `submit_observation`, a database
 * function that writes the envelope and its typed payload in one transaction
 * and is idempotent on `clientUuid`.
 *
 * Why idempotency lives in the database rather than here: two queued retries
 * can arrive concurrently from the same device, and only a unique constraint
 * can arbitrate reliably between them. A check-then-insert in this handler
 * would race.
 */

import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server.js";
import { getCurrentUser } from "@/lib/auth/guards.js";
import { isSupabaseConfigured } from "@/lib/supabase/config.js";
import { validateObservation } from "@/lib/survey/validation.js";

/** Reject an oversized body before parsing it. */
const MAX_BODY_BYTES = 256 * 1024;

export async function POST(request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Traffix is not connected to a database." },
      { status: 503 }
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: "That submission is too large." },
      { status: 413 }
    );
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { error: "The request body is not valid JSON." },
      { status: 400 }
    );
  }

  const user = await getCurrentUser();
  if (!user) {
    // 401 rather than a redirect: the caller is the sync queue, which needs a
    // status code it can act on. The queue treats this as transient, so the
    // record is retried once the session is restored rather than discarded.
    return NextResponse.json(
      { error: "Your session has expired. Sign in again to upload." },
      { status: 401 }
    );
  }

  // --- Required fields --------------------------------------------------
  const required = ["clientUuid", "projectId", "instrumentId", "surveyType"];
  const missing = required.filter((k) => !payload?.[k]);
  if (missing.length > 0) {
    return NextResponse.json(
      {
        error: `The submission is missing: ${missing.join(", ")}.`,
        permanent: true,
      },
      { status: 400 }
    );
  }

  const supabase = await createClient();

  // --- Server-side validation -------------------------------------------
  // The same validation module the field form runs, applied again here. The
  // client check is for the surveyor's benefit; this one is the one that
  // counts, because a request can reach this endpoint without passing through
  // the form at all.
  const { data: questions } = await supabase
    .from("survey_questions")
    .select("code, label, question_type, unit, is_required, options, validation, visible_when, maps_to, display_order")
    .eq("instrument_id", payload.instrumentId);

  const validation = validateObservation(
    {
      clientUuid: payload.clientUuid,
      instrumentId: payload.instrumentId,
      surveyType: payload.surveyType,
      observedAt: payload.observedAt,
      answers: payload.answers ?? {},
      payload: payload.payload ?? {},
    },
    questions ?? []
  );

  if (!validation.ok) {
    // Permanent: the payload itself is unacceptable, so the queue must not
    // retry it. The findings are returned so the surveyor can correct the
    // record rather than lose it.
    return NextResponse.json(
      {
        error:
          validation.errors.length === 1
            ? validation.errors[0].message
            : `${validation.errors.length} problems prevent this record being accepted.`,
        findings: validation.errors,
        permanent: true,
      },
      { status: 422 }
    );
  }

  // --- Submit ------------------------------------------------------------
  const { data, error } = await supabase.rpc("submit_observation", {
    p_payload: {
      clientUuid: payload.clientUuid,
      projectId: payload.projectId,
      instrumentId: payload.instrumentId,
      surveyType: payload.surveyType,
      taskId: payload.taskId ?? null,
      observedAt: payload.observedAt ?? new Date().toISOString(),
      routeId: payload.routeId ?? null,
      alignmentId: payload.alignmentId ?? null,
      stopId: payload.stopId ?? null,
      segmentId: payload.segmentId ?? null,
      groupId: payload.groupId ?? null,
      direction: payload.direction ?? null,
      period: payload.period ?? null,
      deviceId: payload.deviceId ?? null,
      appVersion: payload.appVersion ?? null,
      lon: payload.lon ?? null,
      lat: payload.lat ?? null,
      accuracyM: payload.accuracyM ?? null,
      collectedOffline: payload.collectedOffline ?? false,
      answers: payload.answers ?? {},
      notes: payload.notes ?? null,
      payload: payload.payload ?? {},
    },
  });

  if (error) {
    // 42501 is insufficient privilege: the caller has no collect permission on
    // this project. Permanent — retrying will not change it.
    if (error.code === "42501" || /row-level security/i.test(error.message)) {
      return NextResponse.json(
        {
          error:
            "You do not have permission to submit observations to this project.",
          permanent: true,
        },
        { status: 403 }
      );
    }

    // A constraint violation means the data contradict the schema rules
    // (a negative count, a stop that does not exist). Also permanent.
    if (error.code?.startsWith("23") || error.code === "22023") {
      return NextResponse.json(
        { error: error.message, permanent: true },
        { status: 422 }
      );
    }

    console.error("[traffix] submit_observation failed", error);
    // Anything else is treated as transient so the record stays queued.
    return NextResponse.json(
      { error: "The submission could not be saved. It will be retried." },
      { status: 503 }
    );
  }

  return NextResponse.json(
    {
      observationId: data.observationId,
      duplicate: data.duplicate,
      issueCount: data.issueCount,
      status: data.status,
      // Warnings do not block acceptance, but the surveyor is told about them.
      warnings: validation.warnings,
    },
    { status: data.duplicate ? 200 : 201 }
  );
}

/**
 * Reject other methods explicitly, so a misrouted GET does not fall through
 * to a confusing framework error.
 */
export async function GET() {
  return NextResponse.json(
    { error: "Use POST to submit an observation." },
    { status: 405, headers: { Allow: "POST" } }
  );
}
