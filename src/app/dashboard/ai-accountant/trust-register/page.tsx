"use client";

import { useWorkspaceData } from "@/context/WorkspaceDataContext";
import TrustRegister from "@/components/accounting/TrustRegister";

// Accounting menu → Bank account register (trust).
export default function TrustRegisterPage() {
  const { matters } = useWorkspaceData();
  return (
    <div className="px-10 py-10">
      <h1 className="text-[28px] font-semibold mb-1">Trust account register</h1>
      <p className="text-[14px] text-muted mb-6 max-w-[760px]">Every deposit into and payment out of the trust (IOLTA) account, for every matter, with the running balance.</p>
      <TrustRegister matters={matters} />
    </div>
  );
}
