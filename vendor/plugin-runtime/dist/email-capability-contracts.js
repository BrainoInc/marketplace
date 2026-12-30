import { PLUGIN_CAPABILITY_CONTRACT_VERSIONS } from "./capabilities.js";
import { PluginContractError } from "./model-capability-contracts.js";
export const EMAIL_CAPABILITY_CONTRACT_VERSIONS = {
    "email.send": PLUGIN_CAPABILITY_CONTRACT_VERSIONS["email.send"],
};
/** The headers a plugin may be asked to set. */
export const EMAIL_HEADER_NAMES = ["List-Unsubscribe", "List-Unsubscribe-Post"];
function object(value, label, direction) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new PluginContractError(`${label} must be an object.`, direction);
    }
    return value;
}
function exactKeys(value, allowed, label, direction) {
    const unknown = Object.keys(value).find((key) => !allowed.includes(key));
    if (unknown) {
        throw new PluginContractError(`${label} contains unknown field ${unknown}.`, direction);
    }
}
function text(value, label, direction) {
    if (typeof value !== "string" || !value.trim()) {
        throw new PluginContractError(`${label} is invalid.`, direction);
    }
    return value.trim();
}
function email(value, label) {
    const normalized = text(value, label, "input");
    const displayAddress = normalized.match(/<([^<>]+)>$/)?.[1]?.trim();
    const address = displayAddress ?? normalized;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
        throw new PluginContractError(`${label} is invalid.`, "input");
    }
    return normalized;
}
function addresses(value, label) {
    if (!Array.isArray(value) || value.length === 0) {
        throw new PluginContractError(`${label} must contain at least one recipient.`, "input");
    }
    return value.map((address, index) => email(address, `${label} recipient ${index}`));
}
function optionalAddresses(value) {
    return value === undefined ? undefined : addresses(value, "Email replyTo");
}
function optionalBody(value, label) {
    if (value === undefined)
        return undefined;
    if (typeof value !== "string" || !value.trim()) {
        throw new PluginContractError(`${label} is invalid.`, "input");
    }
    return value;
}
function optionalHeaders(value) {
    if (value === undefined)
        return undefined;
    const headers = object(value, "Email headers", "input");
    const result = {};
    for (const [name, header] of Object.entries(headers)) {
        const known = EMAIL_HEADER_NAMES.find((allowed) => allowed === name);
        if (!known)
            throw new PluginContractError("Email headers are invalid.", "input");
        if (typeof header !== "string" || !header.trim() || header.length > 2_000) {
            throw new PluginContractError("Email headers are invalid.", "input");
        }
        // No line breaks: a header value must never start another header.
        if (/[\r\n]/.test(header)) {
            throw new PluginContractError("Email headers are invalid.", "input");
        }
        result[known] = header;
    }
    return result;
}
function parseSendInput(value) {
    const input = object(value, "Email input", "input");
    exactKeys(input, ["to", "subject", "text", "html", "replyTo", "headers"], "Email input", "input");
    const bodyText = optionalBody(input.text, "Email text");
    const html = optionalBody(input.html, "Email HTML");
    if (!bodyText && !html) {
        throw new PluginContractError("Email must contain text or HTML.", "input");
    }
    const replyTo = optionalAddresses(input.replyTo);
    const headers = optionalHeaders(input.headers);
    return {
        to: addresses(input.to, "Email to"),
        subject: text(input.subject, "Email subject", "input"),
        ...(bodyText ? { text: bodyText } : {}),
        ...(html ? { html } : {}),
        ...(replyTo ? { replyTo } : {}),
        ...(headers ? { headers } : {}),
    };
}
function parseSendOutput(value) {
    const output = object(value, "Email output", "output");
    exactKeys(output, ["externalId"], "Email output", "output");
    return { externalId: text(output.externalId, "Email externalId", "output") };
}
export function parseEmailCapabilityInput(_capability, value) {
    return parseSendInput(value);
}
export function parseEmailCapabilityOutput(_capability, value, _request) {
    return parseSendOutput(value);
}
