import { Internal as InternalCore } from "@valbuild/core";
import { VERSION } from "./version";

export { initVal } from "./initVal";
export type { ValPageDraft } from "./ValPageDraft";

export { Schema, type SerializedSchema } from "@valbuild/core";
export type { SourceObject, SourcePrimitive, Source } from "@valbuild/core";
export type { ValModule, SerializedModule } from "@valbuild/core";
export type {
  FileSource,
  ImageSource,
  MediaSource,
  VideoSource,
} from "@valbuild/core";
export type { RichTextSource } from "@valbuild/core";
export {
  type Val,
  type SerializedVal,
  type ModuleFilePath,
  type ModulePath,
  type SourcePath,
  type JsonOfSource,
} from "@valbuild/core";
export { modules, type ValModules } from "@valbuild/core";
export type { Json, JsonPrimitive } from "@valbuild/core";
export type { ValidationErrors, ValidationError } from "@valbuild/core";
export type { ValidationFix } from "@valbuild/core";
export * as expr from "@valbuild/core";
export { VAL_EXTENSION, type SourceArray } from "@valbuild/core";
export { derefPatch } from "@valbuild/core";
export {
  type SelectorSource,
  type SelectorOf,
  GenericSelector,
} from "@valbuild/core";
export {
  type ValEncodedString,
  type File,
  type Image,
  type Video,
  type RichText,
} from "@valbuild/react/stega";

type InternalWithAstroVersion = Omit<typeof InternalCore, "VERSION"> & {
  VERSION: typeof InternalCore.VERSION & { astro: typeof VERSION };
};

export const Internal: InternalWithAstroVersion = {
  ...InternalCore,
  VERSION: {
    ...InternalCore.VERSION,
    astro: VERSION,
  },
};
