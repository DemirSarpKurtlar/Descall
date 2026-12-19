import { useEffect, useRef } from "react";
import { AnimatePresence } from "framer-motion";
import IncomingCallCard from "./voice/IncomingCallCard";
import { useT } from "../context/LocaleContext";
import { hapticImpactLight, hapticImpactMedium } from "../lib/fluid/haptics";
import { resolveDisplayName } from "../lib/userProfile";
import audioManager from "../lib/audioManager";

/**
 * Floating incoming group call modal, FaceTime-style avatar rings.
 */
export default function GroupCallIncomingModal({ incomingCall, onAccept, onDecline }) {
  const t = useT();
  const onDeclineRef = useRef(onDecline);
  useEffect(() => {
    onDeclineRef.current = onDecline;
  }, [onDecline]);

  // The ring card arrives: one medium tick (iPhone / Android app).
  useEffect(() => {
    if (incomingCall?.groupId) hapticImpactMedium();
  }, [incomingCall?.groupId]);

  useEffect(() => {
    if (!incomingCall?.groupId) return;
    const groupId = incomingCall.groupId;
    const fromUser = incomingCall.fromUser;
    const callType = incomingCall.callType;
    const timer = setTimeout(() => {
      onDeclineRef.current?.(groupId, fromUser?.id, fromUser, callType);
    }, 30_000);
    return () => clearTimeout(timer);
  }, [incomingCall?.groupId, incomingCall?.fromUser?.id, incomingCall?.callType]);

  return (
    <AnimatePresence>
      {incomingCall && (
        <IncomingCallCard
          key="group-incoming-call"
          username={
            incomingCall.fromUser
              ? (resolveDisplayName(incomingCall.fromUser) || incomingCall.fromUser.username)
              : undefined
          }
          user={incomingCall.fromUser}
          callType={incomingCall.callType}
          isGroup
          subtitle={t("Group call")}
          onSilence={() => audioManager.stop("incomingCall")}
          onDecline={() => {
            hapticImpactLight();
            onDecline?.(
              incomingCall.groupId,
              incomingCall.fromUser?.id,
              incomingCall.fromUser,
              incomingCall.callType
            );
          }}
          onAccept={() => {
            hapticImpactLight();
            onAccept?.(
              incomingCall.groupId,
              incomingCall.callType,
              incomingCall.fromUser
            );
          }}
        />
      )}
    </AnimatePresence>
  );
}
