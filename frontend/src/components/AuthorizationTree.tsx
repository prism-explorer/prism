import { describeCredentials } from "@/lib/xdr/credentials";
import type { AuthorizationEntry, AuthorizedInvocationNode } from "@/types";

/** Who authorized a call, and the call tree each authorization covers. */
export default function AuthorizationTree({
  entries,
}: {
  entries: AuthorizationEntry[];
}) {
  return (
    <div className="border-b border-prism-border pb-3">
      <p className="text-prism-muted text-sm mb-2">Authorization</p>
      <ul className="space-y-3">
        {entries.map((entry, i) => (
          <li key={i} className="text-xs">
            <p className="text-prism-muted break-all">
              Authorized by{" "}
              <span className="font-mono">
                {describeCredentials(entry.credentials)}
              </span>
            </p>
            <ul className="mt-1 space-y-1">
              <AuthorizedCall node={entry.root} />
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One call in an authorization tree, with the contract-to-contract calls it made nested under it. */
function AuthorizedCall({ node }: { node: AuthorizedInvocationNode }) {
  return (
    <li className="font-mono break-all">
      {node.label}
      {node.subInvocations.length > 0 && (
        <ul className="mt-1 ml-4 space-y-1 list-disc">
          {node.subInvocations.map((child, i) => (
            <AuthorizedCall key={i} node={child} />
          ))}
        </ul>
      )}
    </li>
  );
}
