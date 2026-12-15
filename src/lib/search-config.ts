export const searchSchema = {
  title: "string",
  description: "string",
  body: "string",
  tags: "string",
  url: "string",
} as const;

export const searchProperties = ["title", "description", "body", "tags"] as const;
