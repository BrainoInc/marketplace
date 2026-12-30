import { PLUGIN_CAPABILITIES, PLUGIN_CAPABILITY_CONTRACT_VERSIONS, } from "./capabilities.js";
export * from "./capabilities.js";
export * from "./collection-listings.js";
export * from "./email-capability-contracts.js";
export * from "./model-capability-contracts.js";
export * from "./team-chat-capability-contracts.js";
export const PLUGIN_PROTOCOL_VERSION = 2;
export class ConnectorError extends Error {
    code;
    status;
    constructor(message, code, status = 400) {
        super(message);
        this.code = code;
        this.status = status;
        this.name = "ConnectorError";
    }
}
const PLUGIN_ID = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const SEMANTIC_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const NETWORK_HOST = /^(?:\*\.)?(?:localhost|[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::\d{1,5})?$/;
const KNOWN_CAPABILITIES = new Set(PLUGIN_CAPABILITIES);
function validateManifest(manifest) {
    if (manifest.protocolVersion !== PLUGIN_PROTOCOL_VERSION) {
        throw new Error(`Unsupported plugin protocol version: ${manifest.protocolVersion}.`);
    }
    if (!PLUGIN_ID.test(manifest.id)) {
        throw new Error("Plugin identifier must be lowercase and dot- or dash-separated.");
    }
    if (!manifest.name.trim())
        throw new Error("Plugin name is required.");
    if (!SEMANTIC_VERSION.test(manifest.version)) {
        throw new Error("Plugin version must be a semantic version.");
    }
    const capabilities = Object.entries(manifest.capabilities);
    if (capabilities.length === 0) {
        throw new Error("A plugin must declare at least one capability.");
    }
    for (const [capability, version] of capabilities) {
        if (!KNOWN_CAPABILITIES.has(capability)) {
            throw new Error(`Unknown plugin capability: ${capability}.`);
        }
        const supported = PLUGIN_CAPABILITY_CONTRACT_VERSIONS[capability];
        if (version !== supported) {
            throw new Error(`Unsupported ${capability} contract version: ${String(version)}; expected ${supported}.`);
        }
    }
    for (const host of manifest.permissions.network) {
        if (!NETWORK_HOST.test(host) || host === "*") {
            throw new Error(`Invalid plugin network host: ${host}.`);
        }
    }
    for (const [key, property] of Object.entries(schemaProperties(manifest.configurationSchema))) {
        // Configuration values are strings, so what a manifest offers for one must be too.
        if (property.default !== undefined && !usableText(property.default)) {
            throw new Error(`Plugin configuration property ${key} has invalid default.`);
        }
        const examples = property.examples;
        if (examples !== undefined &&
            (!Array.isArray(examples) ||
                !examples.every(usableText) ||
                new Set(examples).size !== examples.length)) {
            throw new Error(`Plugin configuration property ${key} has invalid examples.`);
        }
    }
}
function usableText(value) {
    return typeof value === "string" && value.trim().length > 0;
}
function schemaProperties(schema) {
    const properties = schema?.properties;
    if (!properties || typeof properties !== "object" || Array.isArray(properties))
        return {};
    return Object.fromEntries(Object.entries(properties).filter((entry) => Boolean(entry[1]) && typeof entry[1] === "object" && !Array.isArray(entry[1])));
}
/**
 * What a manifest offers for one configuration key: the JSON Schema `default`
 * of that property, and its `examples` as suggested values, default first.
 */
export function pluginConfigurationChoices(manifest, key) {
    const property = schemaProperties(manifest.configurationSchema)[key];
    const fallback = usableText(property?.default) ? property.default : null;
    const examples = Array.isArray(property?.examples) ? property.examples.filter(usableText) : [];
    return {
        default: fallback,
        suggested: [...new Set(fallback ? [fallback, ...examples] : examples)],
    };
}
function immutableManifest(manifest) {
    return Object.freeze({
        ...manifest,
        capabilities: Object.freeze({ ...manifest.capabilities }),
        permissions: Object.freeze({
            network: Object.freeze([...manifest.permissions.network]),
            ...(manifest.permissions.smtp ? { smtp: true } : {}),
        }),
        ...(manifest.configurationSchema
            ? { configurationSchema: Object.freeze({ ...manifest.configurationSchema }) }
            : {}),
        ...(manifest.secretSchema ? { secretSchema: Object.freeze({ ...manifest.secretSchema }) } : {}),
    });
}
function objectValue(value, label) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error(`${label} must be an object.`);
    }
    return value;
}
function optionalSchema(value, label) {
    return value === undefined ? undefined : objectValue(value, label);
}
export function parsePluginManifest(value) {
    const input = objectValue(value, "Plugin manifest");
    if (input.protocolVersion !== PLUGIN_PROTOCOL_VERSION) {
        throw new Error(`Unsupported plugin protocol version: ${input.protocolVersion}.`);
    }
    if (typeof input.id !== "string")
        throw new Error("Plugin identifier must be a string.");
    if (typeof input.name !== "string")
        throw new Error("Plugin name must be a string.");
    if (typeof input.version !== "string")
        throw new Error("Plugin version must be a string.");
    const capabilities = objectValue(input.capabilities, "Plugin capabilities");
    const permissions = objectValue(input.permissions, "Plugin permissions");
    if (!Array.isArray(permissions.network) ||
        permissions.network.some((item) => typeof item !== "string")) {
        throw new Error("Plugin network permissions must be an array of hosts.");
    }
    if (permissions.smtp !== undefined && typeof permissions.smtp !== "boolean") {
        throw new Error("Plugin SMTP permission must be true or false.");
    }
    const configurationSchema = optionalSchema(input.configurationSchema, "Plugin configuration schema");
    const secretSchema = optionalSchema(input.secretSchema, "Plugin secret schema");
    const manifest = {
        protocolVersion: input.protocolVersion,
        id: input.id,
        name: input.name,
        version: input.version,
        capabilities,
        permissions: {
            network: permissions.network,
            ...(permissions.smtp === true ? { smtp: true } : {}),
        },
        ...(configurationSchema ? { configurationSchema } : {}),
        ...(secretSchema ? { secretSchema } : {}),
    };
    validateManifest(manifest);
    return immutableManifest(manifest);
}
export function definePlugin(input) {
    const manifest = parsePluginManifest(input.manifest);
    const declared = new Set(Object.keys(manifest.capabilities));
    const implemented = Object.keys(input.capabilities);
    for (const capability of declared) {
        if (!input.capabilities[capability]) {
            throw new Error(`Plugin does not implement declared capability: ${capability}.`);
        }
    }
    for (const capability of implemented) {
        if (!declared.has(capability)) {
            throw new Error(`Plugin implements undeclared capability: ${capability}.`);
        }
    }
    return Object.freeze({
        manifest,
        capabilities: Object.freeze({ ...input.capabilities }),
    });
}
export function pluginCapability(plugin, capability) {
    const implementation = plugin.capabilities[capability];
    if (!implementation) {
        throw new Error(`Plugin ${plugin.manifest.id} does not provide ${capability}.`);
    }
    return implementation;
}
export function pluginProvidesCapability(manifest, capability) {
    return manifest.capabilities[capability] === PLUGIN_CAPABILITY_CONTRACT_VERSIONS[capability];
}
