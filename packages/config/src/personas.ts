export const PERSONAS = ["DEGEN", "CFO", "QUANT", "CUSTOM"] as const;

export type Persona = (typeof PERSONAS)[number];

export const PERSONA_LABELS: Record<Persona, string> = {
  DEGEN: "Degen",
  CFO: "CFO",
  QUANT: "Quant",
  CUSTOM: "Custom",
};
