import { z } from "zod";

export const feedbackMaxLength = 1200;
export const feedbackSchema = z.strictObject({
  id: z.uuid(),
  view: z.enum([
    "today",
    "tasks",
    "plan",
    "goals",
    "review",
    "insights",
    "settings",
  ]),
  message: z.string().trim().min(1).max(feedbackMaxLength),
});
export type Feedback = z.infer<typeof feedbackSchema>;
