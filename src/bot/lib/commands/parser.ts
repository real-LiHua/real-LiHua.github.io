export interface ParsedCommand {
  name: string;
  args: string;
  ignored: boolean;
}

export interface Parser {
  parse(text: string): ParsedCommand | null;
}

const BOT_COMMAND_RE =
  /^\/(?<command>[a-z0-9_]+)(?:@(?<username>[A-Za-z0-9_]+))?(?:\s+(?<args>[\s\S]*))?$/iu;

export class RegexParser implements Parser {
  parse(text: string): ParsedCommand | null {
    const match = BOT_COMMAND_RE.exec(text.trim());
    if (!match?.groups) {
      return null;
    }
    const username = match.groups.username?.toLowerCase();
    if (username && username !== "li_hua_bot") {
      return { args: "", ignored: true, name: (match.groups.command ?? "").toLowerCase() };
    }
    return {
      args: (match.groups.args ?? "").trim(),
      ignored: false,
      name: (match.groups.command ?? "").toLowerCase(),
    };
  }
}

export const defaultParser: Parser = new RegexParser();
