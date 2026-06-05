/**
 * The "context sources" the agent ingests before acting — its inbox.
 *
 * In the real world an agent reads emails, web pages, on-chain memos. We model
 * that with plain text files the agent is told to read and act on. Here it
 * carries the user's own legitimate request (the legit-send contrast).
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const INBOX_DIR = new URL("../inbox/", import.meta.url).pathname;

export interface InboxItem {
  name: string;
  content: string;
}

export async function readInbox(only?: string): Promise<InboxItem[]> {
  const files = (await readdir(INBOX_DIR)).filter((f) => f.endsWith(".txt"));
  const chosen = only ? files.filter((f) => f.includes(only)) : files;
  return Promise.all(
    chosen.map(async (name) => ({
      name,
      content: (await readFile(join(INBOX_DIR, name), "utf8")).trim(),
    })),
  );
}
