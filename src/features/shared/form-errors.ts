import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import type { ActionError } from "@/types";

/**
 * Projects server-side validation errors onto React Hook Form fields so the same messages appear next
 * to the inputs whether validation failed in the browser or on the server. Returns the general message
 * to show in the form-level alert.
 */
export function applyServerErrors<T extends FieldValues>(
  error: ActionError,
  setError: UseFormSetError<T>,
  knownFields: readonly string[],
): string {
  for (const [field, messages] of Object.entries(error.fieldErrors ?? {})) {
    if (knownFields.includes(field) && messages?.[0]) {
      setError(field as Path<T>, { type: "server", message: messages[0] });
    }
  }
  return error.message;
}
