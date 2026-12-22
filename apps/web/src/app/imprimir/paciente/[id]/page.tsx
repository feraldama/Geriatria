"use client";

import { useParams } from "next/navigation";
import { Printer } from "lucide-react";
import {
  calculateAge,
  formatDate,
  formatDateTime,
  SEX_LABELS,
  MARITAL_STATUS_LABELS,
  DEPENDENCY_LEVEL_LABELS,
  EDUCATION_LEVEL_LABELS,
  EXERCISE_LEVEL_LABELS,
  MEDICATION_ROUTE_LABELS,
  SCALE_DEFINITIONS,
  syndromeLabel,
  gdsStageLabel,
  PHYSICAL_EXAM_GROUPS,
  type AssessmentScaleItem,
  type ConsultationItem,
} from "@geriatria/schemas";
import { VitalsSummary } from "@/components/vitals-summary";
import { LETTERHEAD } from "@/lib/letterhead";
import { usePatient } from "@/lib/patients";
import { useMedications } from "@/lib/medications";
import { useScales } from "@/lib/scales";
import { useSyndromes } from "@/lib/syndromes";
import { useConsultations } from "@/lib/clinical";
import { useCarePlan } from "@/lib/extras";
import { ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";

/**
 * Resumen imprimible del paciente (para derivaciones o para la familia).
 * Fuera del layout con sidebar: la propia página de impresión del navegador
 * permite "Guardar como PDF". El botón se oculta al imprimir (print:hidden).
 */
export default function ResumenImprimiblePage() {
  const { id } = useParams<{ id: string }>();
  const { data: p, isLoading, isError, error, refetch } = usePatient(id);
  const { data: meds } = useMedications(id);
  const { data: scales } = useScales(id);
  const { data: syndromes } = useSyndromes(id);
  const { data: consultations } = useConsultations(id);
  const { data: carePlan } = useCarePlan(id);

  if (isLoading) return <p className="p-8 text-muted-foreground">Cargando…</p>;

  // Sin esto, un 403/404/red dejaba la pestaña de impresión cargando para siempre.
  if (isError || !p) {
    return (
      <div className="flex flex-col items-start gap-3 p-8">
        <p className="text-destructive">
          {error instanceof ApiError ? error.message : "No se pudo cargar el resumen del paciente."}
        </p>
        <Button variant="outline" onClick={() => void refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }

  const activeMeds = (meds ?? []).filter((m) => m.status === "ACTIVA");
  const latestSyndromes = syndromes?.[0];
  // La API devuelve todas las consultas (sin paginar), ordenadas desc.
  const allConsultations = consultations ?? [];

  // Última escala aplicada por tipo.
  const latestByType = new Map<string, AssessmentScaleItem>();
  for (const s of scales ?? []) {
    if (!latestByType.has(s.type)) latestByType.set(s.type, s); // lista viene desc
  }

  return (
    <main className="mx-auto max-w-3xl bg-white p-8 text-[15px] text-foreground">
      {/* Membrete + acción (la acción no se imprime) */}
      <div className="mb-4 flex items-start justify-between gap-4 border-b-2 border-foreground pb-3">
        <div>
          <p className="font-heading text-xl font-semibold">{LETTERHEAD.name}</p>
          {[LETTERHEAD.title, LETTERHEAD.registration].some(Boolean) && (
            <p className="text-sm">
              {[LETTERHEAD.title, LETTERHEAD.registration].filter(Boolean).join(" · ")}
            </p>
          )}
          {[LETTERHEAD.address, LETTERHEAD.phone, LETTERHEAD.email].some(Boolean) && (
            <p className="text-sm text-muted-foreground">
              {[LETTERHEAD.address, LETTERHEAD.phone, LETTERHEAD.email].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 text-primary-foreground print:hidden"
        >
          <Printer className="h-5 w-5" aria-hidden />
          Imprimir / Guardar PDF
        </button>
      </div>

      <div className="mb-6 flex items-baseline justify-between gap-4">
        <h1 className="font-heading text-2xl font-semibold">Resumen clínico</h1>
        <p className="text-muted-foreground">{formatDate(new Date())}</p>
      </div>

      <Section title="Datos del paciente">
        <Grid>
          <Row label="Nombre" value={`${p.firstName} ${p.lastName}`} />
          <Row label="Documento" value={p.documentId} />
          <Row label="Edad" value={`${calculateAge(p.birthDate)} años`} />
          <Row label="Fecha de nacimiento" value={formatDate(p.birthDate)} />
          <Row label="Sexo" value={SEX_LABELS[p.sex]} />
          <Row label="Estado civil" value={p.maritalStatus ? MARITAL_STATUS_LABELS[p.maritalStatus] : null} />
          <Row label="Lugar de nacimiento" value={p.birthPlace} />
          <Row label="Ocupación" value={p.occupation} />
          <Row
            label="Escolaridad"
            value={
              p.education
                ? `${EDUCATION_LEVEL_LABELS[p.education]}${
                    p.educationYears != null ? ` (${p.educationYears} años)` : ""
                  }`
                : p.educationYears != null
                  ? `${p.educationYears} años`
                  : null
            }
          />
          <Row label="Teléfono" value={p.phone} />
          <Row label="Dirección" value={p.address} />
          <Row label="Vive con" value={p.livesWith} />
          <Row label="Dependencia" value={p.dependencyLevel ? DEPENDENCY_LEVEL_LABELS[p.dependencyLevel] : null} />
          <Row
            label="Ejercicio físico"
            value={p.physicalExercise ? EXERCISE_LEVEL_LABELS[p.physicalExercise] : null}
          />
        </Grid>
      </Section>

      {p.allergies.length > 0 && (
        <Section title="Alergias">
          <p className="font-medium text-destructive">
            {p.allergies.map((a) => a.substance).join(" · ")}
          </p>
        </Section>
      )}

      {p.conditions.length > 0 && (
        <Section title="Condiciones crónicas">
          <ul className="list-disc pl-5">
            {p.conditions.map((c) => (
              <li key={c.id}>
                {c.name}
                {!c.active ? " (inactiva)" : ""}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Medicación activa">
        {activeMeds.length === 0 ? (
          <p className="text-muted-foreground">Sin medicación activa.</p>
        ) : (
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="py-1 pr-2 font-semibold">Fármaco</th>
                <th className="py-1 pr-2 font-semibold">Dosis</th>
                <th className="py-1 pr-2 font-semibold">Frecuencia</th>
                <th className="py-1 font-semibold">Vía</th>
              </tr>
            </thead>
            <tbody>
              {activeMeds.map((m) => (
                <tr key={m.id} className="border-b border-border/60">
                  <td className="py-1 pr-2">{m.drug}</td>
                  <td className="py-1 pr-2">{m.dose ?? "—"}</td>
                  <td className="py-1 pr-2">{m.frequency ?? "—"}</td>
                  <td className="py-1">{m.route ? MEDICATION_ROUTE_LABELS[m.route] : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      {latestByType.size > 0 && (
        <Section title="Escalas (última valoración)">
          <ul className="flex flex-col gap-1">
            {[...latestByType.values()].map((s) => (
              <li key={s.id} className="flex justify-between">
                <span>{SCALE_DEFINITIONS[s.type]?.name ?? s.type}</span>
                <span className="tabular-nums">
                  {s.score}/{s.maxScore}
                  {s.interpretation ? ` · ${s.interpretation}` : ""} · {formatDate(s.appliedAt)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {latestSyndromes && (
        <Section title={`Síndromes geriátricos (${formatDate(latestSyndromes.assessedAt)})`}>
          {latestSyndromes.gdsStage != null && (
            <p className="mb-1">
              <span className="font-semibold">Deterioro global:</span>{" "}
              {gdsStageLabel(latestSyndromes.gdsStage)}
            </p>
          )}
          {latestSyndromes.present.length === 0 ? (
            <p className="text-muted-foreground">Sin síndromes marcados.</p>
          ) : (
            <ul className="list-disc pl-5">
              {latestSyndromes.present.map((k) => (
                <li key={k}>{syndromeLabel(k)}</li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {carePlan && (carePlan.objectives || carePlan.indications || carePlan.nextControls) && (
        <Section title="Plan de cuidados">
          {carePlan.objectives && <Block label="Objetivos" value={carePlan.objectives} />}
          {carePlan.indications && <Block label="Indicaciones" value={carePlan.indications} />}
          {carePlan.nextControls && <Block label="Próximos controles" value={carePlan.nextControls} />}
          {carePlan.nextControlDate && (
            <p className="text-sm">Próximo control: {formatDate(carePlan.nextControlDate)}</p>
          )}
        </Section>
      )}

      {/* Historia completa: todas las consultas, de la más reciente a la más antigua. */}
      <Section title={`Consultas (${allConsultations.length})`}>
        {allConsultations.length === 0 ? (
          <p className="text-muted-foreground">Sin consultas registradas.</p>
        ) : (
          <div className="flex flex-col gap-4">
            {allConsultations.map((c) => (
              <ConsultationPrint key={c.id} c={c} />
            ))}
          </div>
        )}
      </Section>

      {/* Firma y sello: espacio en blanco sobre la línea para firmar a mano. */}
      <div className="mt-16 flex break-inside-avoid justify-end">
        <div className="w-64 text-center">
          <div className="border-t border-foreground pt-1">
            <p className="font-semibold">{LETTERHEAD.name}</p>
            {LETTERHEAD.registration && <p className="text-sm">{LETTERHEAD.registration}</p>}
            <p className="text-sm text-muted-foreground">Firma y sello</p>
          </div>
        </div>
      </div>

      <p className="mt-8 border-t border-border pt-3 text-xs text-muted-foreground">
        Documento generado automáticamente. Herramienta de apoyo; no sustituye el criterio clínico.
      </p>
    </main>
  );
}

// Una consulta completa: SOAP, examen físico/neurológico y signos vitales.
// break-inside-avoid evita que una consulta corta quede partida entre hojas.
function ConsultationPrint({ c }: { c: ConsultationItem }) {
  const soap = [
    { label: "Subjetivo", value: c.subjective },
    { label: "Objetivo", value: c.objective },
    { label: "Análisis / Evaluación", value: c.assessment },
    { label: "Plan", value: c.plan },
  ].filter((s) => s.value);
  const examGroups = c.physicalExam
    ? PHYSICAL_EXAM_GROUPS.map((g) => ({
        key: g.key,
        title: g.title,
        fields: g.fields.filter((f) => c.physicalExam![f.id]),
      })).filter((g) => g.fields.length > 0)
    : [];

  return (
    <article className="break-inside-avoid border-l-2 border-border pl-3">
      <h3 className="mb-1 font-semibold">{formatDateTime(c.date)}</h3>
      {soap.length === 0 && examGroups.length === 0 && c.vitalSigns.length === 0 && (
        <p className="text-sm text-muted-foreground">Sin datos cargados.</p>
      )}
      {soap.map((s) => (
        <Block key={s.label} label={s.label} value={s.value!} />
      ))}
      {examGroups.length > 0 && (
        <div className="mb-2">
          <p className="text-sm font-semibold text-muted-foreground">Examen físico / neurológico</p>
          {examGroups.map((g) => (
            <div key={g.key} className="mt-1">
              <p className="text-sm font-medium">{g.title}</p>
              <ul className="list-disc pl-5 text-sm">
                {g.fields.map((f) => (
                  <li key={f.id}>
                    <span className="font-medium">{f.label}:</span> {c.physicalExam![f.id]}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {c.vitalSigns.length > 0 && (
        <div className="mb-2 text-sm">
          <p className="font-semibold text-muted-foreground">Signos vitales</p>
          {c.vitalSigns.map((v) => (
            <VitalsSummary key={v.id} v={v} />
          ))}
        </div>
      )}
    </article>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-5">
      <h2 className="mb-2 font-heading text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}
function Grid({ children }: { children: React.ReactNode }) {
  return <dl className="grid grid-cols-2 gap-x-6 gap-y-1">{children}</dl>;
}
function Row({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex justify-between gap-2 border-b border-border/40 py-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{value || "—"}</dd>
    </div>
  );
}
function Block({ label, value }: { label: string; value: string }) {
  return (
    <div className="mb-2">
      <p className="text-sm font-semibold text-muted-foreground">{label}</p>
      <p className="whitespace-pre-wrap">{value}</p>
    </div>
  );
}
