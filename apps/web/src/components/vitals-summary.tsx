import type { VitalSignItem } from "@geriatria/schemas";

// Muestra los valores no nulos de un registro de signos vitales.
export function VitalsSummary({ v }: { v: VitalSignItem }) {
  const items: string[] = [];
  if (v.systolic && v.diastolic) items.push(`PA ${v.systolic}/${v.diastolic} mmHg`);
  if (v.heartRate) items.push(`FC ${v.heartRate} lpm`);
  if (v.respiratoryRate) items.push(`FR ${v.respiratoryRate} rpm`);
  if (v.temperature) items.push(`Tº ${v.temperature} °C`);
  if (v.oxygenSat) items.push(`SatO₂ ${v.oxygenSat}%`);
  if (v.weight) items.push(`Peso ${v.weight} kg`);
  if (v.height) items.push(`Talla ${v.height} cm`);
  if (v.bmi) items.push(`IMC ${v.bmi}`);
  if (v.calfCircumference) items.push(`C. pantorrilla ${v.calfCircumference} cm`);
  if (v.bloodGlucose) items.push(`Glicemia capilar ${v.bloodGlucose} mg/dL`);
  if (v.gripStrength) items.push(`Fuerza de agarre ${v.gripStrength} kg`);
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {items.map((it) => (
        <li key={it} className="tabular-nums">
          {it}
        </li>
      ))}
    </ul>
  );
}
