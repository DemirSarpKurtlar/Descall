/**
 * Aramayı devret: the parts that show without a call on this device yet (the full-screen ask
 * on the target, the "Bilgisayardan alındı" capsule after it took the call). Lazy, mounted by
 * App only while useCall's handoff has one of them.
 */
import { HandoffAskSheet, HandoffReceived } from "./CallHandoff.jsx";

export default function CallHandoffHost({ call }) {
  const handoff = call?.handoff;
  if (!handoff) return null;
  return (
    <>
      <HandoffAskSheet handoff={handoff} />
      <HandoffReceived handoff={handoff} active={call?.mode === "active"} />
    </>
  );
}
