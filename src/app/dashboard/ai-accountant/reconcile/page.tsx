"use client";

import { useCallback } from "react";
import { useWorkspaceData } from "@/context/WorkspaceDataContext";
import TrustReconcile from "@/components/accounting/TrustReconcile";

// Accounting menu → Reconcile account (monthly three-way trust reconciliation).
export default function ReconcilePage() {
  const { matters, clients } = useWorkspaceData();
  const clientName = useCallback((id: string | null) => clients.find((c) => c.id === id)?.name ?? "", [clients]);
  return (
    <div className="px-10 py-10">
      <h1 className="text-[28px] font-semibold mb-1">Reconcile trust account</h1>
      <p className="text-[14px] text-muted mb-6 max-w-[760px]">The monthly three-way reconciliation: bank statement, trust register and client ledgers.</p>
      <TrustReconcile matters={matters} clientName={clientName} />
    </div>
  );
}
