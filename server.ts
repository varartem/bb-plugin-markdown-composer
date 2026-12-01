import type { BbPluginApi } from "@get-bb/plugin-sdk";

// Everything runs in the composer; the server side only registers the plugin.
export default function plugin(bb: BbPluginApi) {
  void bb;
}
