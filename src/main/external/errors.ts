import { LocalizedString } from "common/types";

/** A failure we have a specific explanation for */
export class ExternalInstallError extends Error {
  localized: LocalizedString;

  constructor(key: string, variables: Record<string, string> = {}) {
    super(key);
    this.localized = [key, variables];
  }
}
