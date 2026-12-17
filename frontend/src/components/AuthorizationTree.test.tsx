import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Address, Keypair, xdr } from "@stellar/stellar-sdk";
import AuthorizationTree from "./AuthorizationTree";
import { decodeSimulationAuthorizations } from "@/lib/xdr/simulation";

const CONTRACT_ID = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";

function contractFnCall(
  fn: string,
  subInvocations: xdr.SorobanAuthorizedInvocation[] = []
): xdr.SorobanAuthorizedInvocation {
  return new xdr.SorobanAuthorizedInvocation({
    function:
      xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: new Address(CONTRACT_ID).toScAddress(),
          functionName: fn,
          args: [],
        })
      ),
    subInvocations,
  });
}

/**
 * How deeply nested (in <li> elements) the text `label` renders. Sibling
 * calls share a depth; a call nested under one of them is deeper.
 */
function liDepthAt(html: string, label: string): number {
  const index = html.indexOf(label);
  expect(index, `expected ${label} in markup`).toBeGreaterThanOrEqual(0);
  const prefix = html.slice(0, index);
  const opens = (prefix.match(/<li(?:\s|>)/g) ?? []).length;
  const closes = (prefix.match(/<\/li>/g) ?? []).length;
  return opens - closes;
}

describe("AuthorizationTree", () => {
  it("renders two sibling sub-invocations at the same depth under their root (#448)", () => {
    const author = Keypair.random().publicKey();
    const entry = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address: new Address(author).toScAddress(),
          nonce: new xdr.Int64(5),
          signatureExpirationLedger: 1234,
          signature: xdr.ScVal.scvVoid(),
        })
      ),
      // bump_note is a sibling of put_note, not a child of it, and its own
      // sub-invocation (touch_note) sits one level deeper than both.
      rootInvocation: contractFnCall("write_showcase_note", [
        contractFnCall("put_note"),
        contractFnCall("bump_note", [contractFnCall("touch_note")]),
      ]),
    });
    const entries = decodeSimulationAuthorizations([entry]);

    const html = renderToStaticMarkup(
      createElement(AuthorizationTree, { entries })
    );

    expect(html).toContain("Authorized by");
    expect(html).toContain(author);
    expect(html).not.toContain("→");

    const root = `${CONTRACT_ID}.write_showcase_note()`;
    const putNote = `${CONTRACT_ID}.put_note()`;
    const bumpNote = `${CONTRACT_ID}.bump_note()`;
    const touchNote = `${CONTRACT_ID}.touch_note()`;

    expect(liDepthAt(html, putNote)).toBe(liDepthAt(html, bumpNote));
    expect(liDepthAt(html, touchNote)).toBe(liDepthAt(html, bumpNote) + 1);
    expect(liDepthAt(html, root)).toBeLessThan(liDepthAt(html, putNote));
  });
});
