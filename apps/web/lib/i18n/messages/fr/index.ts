import m0 from "./access";
import m1 from "./admin";
import m2 from "./api";
import m3 from "./backups";
import m5 from "./clusters";
import m4 from "./clusters-data";
import m6 from "./common";
import m7 from "./deployments";
import m8 from "./exposures";
import m9 from "./imports";
import m10 from "./networks";
import m11 from "./operations";
import m12 from "./overview";
import m13 from "./redis";
import m14 from "./servers";
import m15 from "./templates";
import translated from "./translated";

export const frMessages: Record<string, string> = {
  ...translated,
  ...m0,
  ...m1,
  ...m2,
  ...m3,
  ...m4,
  ...m5,
  ...m6,
  ...m7,
  ...m8,
  ...m9,
  ...m10,
  ...m11,
  ...m12,
  ...m13,
  ...m14,
  ...m15,
};
