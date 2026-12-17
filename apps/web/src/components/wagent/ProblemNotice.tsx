import { useGT } from "gt-react";
import type { Problem } from "./store";

export function ProblemNotice({ code }: { code: Problem }) {
  const gt = useGT();
  const messages = {
    address: gt`Enter an HTTP or HTTPS address without a path or credentials.`,
    credentials: gt`Check your WAgent username and password.`,
    expired: gt`Your WAgent session expired. Sign in again.`,
    conflict: gt`The session changed. Refresh and review it before sending.`,
    unavailable: gt`Unable to reach WAgent. Check the address and network.`,
    uncertain: gt`Delivery is unconfirmed. Review the latest messages before sending again.`,
    rejected: gt`WAgent rejected this request. Review the session status.`,
    invalid: gt`Unexpected WAgent response. Check the Companion version.`,
    directory: gt`Choose an existing directory on the WAgent server.`,
    account: gt`No available account. Choose another account or agent.`,
    createUnknown: gt`Creation is unconfirmed. Check the request before creating another session.`,
    controlUnknown: gt`WAgent could not confirm this change. Check the session before trying again.`,
  };
  return (
    <p role="alert" className="text-sm text-destructive">
      {messages[code]}
    </p>
  );
}
