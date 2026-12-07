// Generated from the staff-exported app manifest. Review alias/schema diffs before replacing.
import type { GeneratedSchema, GeneratedContactSchema } from "@zyno-io/zynosuite-sdk";
export type CrmContactRead = {
"nickname": string | null;
"topics": Array<string> | null;
"membership": string | null;
};
export type CrmContactWrite = {
"nickname"?: string | null;
"topics"?: Array<"news" | "offers"> | null;
};
export const contactSchema: GeneratedContactSchema<CrmContactRead, CrmContactWrite> = JSON.parse("{\"formatVersion\":1,\"appId\":\"example-app\",\"type\":{\"key\":\"contact\",\"typeId\":\"example-contact-type\",\"definitionId\":\"example-contact-definition\",\"schemaDigest\":\"example-contact-digest\",\"fields\":[{\"id\":\"contact-nickname-id\",\"alias\":\"nickname\",\"type\":\"text\",\"optional\":true},{\"id\":\"contact-topics-id\",\"alias\":\"topics\",\"type\":\"multiSelect\",\"options\":[{\"value\":\"news\"},{\"value\":\"offers\"}],\"optional\":true},{\"id\":\"contact-membership-id\",\"alias\":\"membership\",\"type\":\"enum\",\"options\":[{\"value\":\"standard\"},{\"value\":\"gold\"}]}],\"writeFieldIds\":[\"contact-nickname-id\",\"contact-topics-id\"]},\"writeFieldIds\":[\"contact-nickname-id\",\"contact-topics-id\"]}");
export interface AppModels {
public: Record<never, never>;
member: Record<never, never>;
owned: Record<never, never>;
}
export const schema: GeneratedSchema<AppModels> = JSON.parse("{\"formatVersion\":1,\"appId\":\"example-app\",\"schemaDigest\":\"example-contact-manifest-digest\",\"views\":{\"public\":{},\"member\":{},\"owned\":{}},\"crmContact\":{\"key\":\"contact\",\"typeId\":\"example-contact-type\",\"definitionId\":\"example-contact-definition\",\"schemaDigest\":\"example-contact-digest\",\"fields\":[{\"id\":\"contact-nickname-id\",\"alias\":\"nickname\",\"type\":\"text\",\"optional\":true},{\"id\":\"contact-topics-id\",\"alias\":\"topics\",\"type\":\"multiSelect\",\"options\":[{\"value\":\"news\"},{\"value\":\"offers\"}],\"optional\":true},{\"id\":\"contact-membership-id\",\"alias\":\"membership\",\"type\":\"enum\",\"options\":[{\"value\":\"standard\"},{\"value\":\"gold\"}]}],\"writeFieldIds\":[\"contact-nickname-id\",\"contact-topics-id\"]}}");
