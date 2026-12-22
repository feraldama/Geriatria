/**
 * Membrete fijo de los documentos imprimibles (encabezado y firma).
 * Para cambiar un dato, editarlo acá y desplegar. Los campos en null no se muestran.
 */
export const LETTERHEAD: {
  name: string;
  title: string | null; // ej. "Médica especialista en Geriatría"
  registration: string | null; // ej. "Reg. Prof. Nº 12345"
  address: string | null;
  phone: string | null;
  email: string | null;
} = {
  name: "Dra. Verónica Miranda Aldama",
  title: "Médica especialista en Geriatría",
  registration: "Reg. Prof. Nº 18.966",
  address: null,
  phone: "Tel.: 0994395529",
  email: null,
};
