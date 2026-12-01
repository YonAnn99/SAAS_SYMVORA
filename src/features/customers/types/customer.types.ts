export interface NewCustomerForm {
  nombre: string;
  telefono: string;
  email: string;
  rfc: string;
  razon_social: string;
  regimen_fiscal_receptor: string;
  uso_cfdi: string;
  codigo_postal: string;
  /** Etiqueta «Entreno» (solo Armada; migración 157). */
  es_entreno: boolean;
}

export const EMPTY_NEW_CUSTOMER: NewCustomerForm = {
  nombre: "",
  telefono: "",
  email: "",
  rfc: "",
  razon_social: "",
  regimen_fiscal_receptor: "",
  uso_cfdi: "",
  codigo_postal: "",
  es_entreno: false,
};

export type CreditMetodoPago =
  | "EFECTIVO"
  | "TARJETA"
  | "TRANSFERENCIA"
  | "TARJETA_TERMINAL";