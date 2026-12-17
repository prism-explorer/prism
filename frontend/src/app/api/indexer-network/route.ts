import { NextResponse } from "next/server";
import { isIndexerConfigured, getIndexerDb } from "@/lib/indexed-db";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isIndexerConfigured()) {
    return NextResponse.json(
      { error: "Indexer not configured" },
      { status: 404 }
    );
  }

  try {
    const db = getIndexerDb();
    const record = await db.indexerNetwork.findUnique({ where: { id: 1 } });

    if (!record) {
      return NextResponse.json(
        { error: "Network passphrase not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({ networkPassphrase: record.networkPassphrase });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
