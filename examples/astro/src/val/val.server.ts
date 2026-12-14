import {
  initValServer,
  initValContent,
  createPrettierFormatter,
} from "@valbuild/astro/server";
import { config } from "../../val.config";
import valModules from "../../val.modules";

const { valApiHandler } = initValServer(valModules, config, {
  formatter: createPrettierFormatter(() => import("prettier"), {
    projectRoot: process.cwd(),
  }),
});

const {
  fetchVal,
  fetchValKey,
  fetchValRoute,
  fetchValRouteUrl,
  fetchValDraft,
} = initValContent(config, valModules);

export {
  valApiHandler,
  fetchVal,
  fetchValKey,
  fetchValRoute,
  fetchValRouteUrl,
  fetchValDraft,
};
