import type { Message, Part } from "../ir.ts";
import { linesOf, parseState } from "./dot.ts";

const END = /^@!@!@ENDMSG \d+ @!@!@$/,
 START = /@!@!@STARTMSG (\d+):(\d+) @!@!@$/,

 isCutMarker = (lastLine: string) => lastLine.startsWith("@!@!@");

function cutMessage(open: Message[]) {
  for (let i = open.length - 1; i > 0 && open[i].body.length === 0; i--) {open[i - 1].body.pop();}
  return open[0]?.body.length ? open[0] : undefined;
}

export function* readMessages(tlcOut: string | Iterable<string>): Generator<Part> {
  const lines = linesOf(tlcOut)[Symbol.iterator](),
   open: Message[] = [];
  try {
    for (let next = lines.next(); !next.done;) {
      const line = next.value;
      next = lines.next();
      if (next.done && (!line || isCutMarker(line))) {break;}
      const start = START.exec(line);
      if (start) {
        const message: Message = { body: [], code: Number(start[1]), level: Number(start[2]) };
        if (start.index) {message.beforeMarker = line.slice(0, start.index);}
        open.at(-1)?.body.push(message);
        open.push(message);
      } else if (END.test(line)) {
        const done = open.pop();
        if (done && open.length === 0) {yield done;}
      } else if (open.length > 0) {open.at(-1).body.push(line);}
      else {yield line;}
    }
  } finally {
    lines.return?.();
  }
  const cut = cutMessage(open);
  if (cut) {yield cut;}
}

export const textOf = ({ body }: Message) =>
  body.filter((part) => typeof part === "string").join("\n");

export const actionOf = (m: Message) => /^\d+: (?:Back to state: )?<([^\s>]+)/.exec(textOf(m))?.[1];

export const messageState = (m: Message) => {
  const lines = textOf(m).split("\n"),
   body: string[] = [];
  for (let i = 1; i < lines.length && lines[i].trim(); i++) {body.push(lines[i]);}
  return parseState(body.join("\n"));
};
