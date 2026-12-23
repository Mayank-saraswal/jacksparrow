import { googlecontacts } from "@corsair-dev/googlecontacts";
import { googleslides } from "@corsair-dev/googleslides";
import { googledrive } from "@corsair-dev/googledrive";
import { googledocs } from "@corsair-dev/googledocs";
import { googlesheets } from "@corsair-dev/googlesheets";

export const workspaceScopes = {
  googledrive: "drive.metadata.readonly",
  googledocs: "documents.readonly",
  googlesheets: "spreadsheets.readonly",
  googlecontacts: "contacts.readonly",
  googleslides: "presentations.readonly",
} as const;

// The SDK's defaults also request writes. Narrow the grant at its source in
// both the setup script and the live tenant client, before URL generation.
export function googleReaders() {
  const plugins = [
    googledrive(),
    googledocs(),
    googlesheets(),
    googlecontacts(),
    googleslides(),
  ] as const;
  for (const plugin of plugins) {
    if (!plugin.oauthConfig) throw Error("Missing Google OAuth configuration");
    plugin.oauthConfig.scopes = [
      "https://www.googleapis.com/auth/" + workspaceScopes[plugin.id],
    ];
  }
  return plugins;
}
