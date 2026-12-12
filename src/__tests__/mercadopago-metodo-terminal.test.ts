import { describe, expect, it, vi } from "vitest";
import { guardarMetodoTerminal } from "@/features/payments/services/mercadopago/conciliar";
import type { MpOrder } from "@/features/payments/services/mercadopago/orders";

const conMetodo: MpOrder = {
  id: "ord_1",
  status: "processed",
  transactions: { payments: [{ id: "p1", payment_method: { id: "master", type: "debit_card" } }] },
};
const sinMetodo: MpOrder = { id: "ord_2", status: "processed", transactions: { payments: [{ id: "p2" }] } };

function clienteFalso(rpc: ReturnType<typeof vi.fn>) {
  return { rpc } as unknown as Parameters<typeof guardarMetodoTerminal>[0];
}

describe("guardarMetodoTerminal (fase A: solo captura)", () => {
  it("guarda el método que informa Mercado Pago", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    await guardarMetodoTerminal(clienteFalso(rpc), "ord_1", conMetodo);
    expect(rpc).toHaveBeenCalledWith("registrar_metodo_terminal", {
      p_mp_order_id: "ord_1",
      p_payment_method: { id: "master", type: "debit_card" },
    });
  });

  it("no llama a la base si la orden no trae método de pago", async () => {
    const rpc = vi.fn();
    await guardarMetodoTerminal(clienteFalso(rpc), "ord_2", sinMetodo);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("un fallo al guardar NO se propaga: el cobro ya está confirmado", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: { message: "boom" } });
    await expect(guardarMetodoTerminal(clienteFalso(rpc), "ord_1", conMetodo)).resolves.toBeUndefined();
    const rpcLanza = vi.fn().mockRejectedValue(new Error("red caída"));
    await expect(guardarMetodoTerminal(clienteFalso(rpcLanza), "ord_1", conMetodo)).resolves.toBeUndefined();
  });
});
