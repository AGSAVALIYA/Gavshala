import { zValidator } from "@hono/zod-validator";
import type { ZodType } from "zod";
import { ApiError } from "./errors";

/** Validates the JSON body; the first problem becomes the error code. */
export const body = <T extends ZodType>(schema: T) =>
  zValidator("json", schema, (result) => {
    if (!result.success) {
      // Our own messages are codes like "invalid_phone"; Zod's built-in ones are English sentences,
      // which the screens cannot translate, so those become the general "check and try again".
      const message = result.error.issues[0]?.message ?? "";
      throw new ApiError(400, /^[a-z_]+$/.test(message) ? message : "invalid_input");
    }
  });
