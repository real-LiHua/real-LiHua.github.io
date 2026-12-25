export const searchSchema = {
  body: "string",
  description: "string",
  tags: "string",
  title: "string",
  url: "string",
} as const;

export const searchProperties = ["title", "description", "body", "tags"] as const;
