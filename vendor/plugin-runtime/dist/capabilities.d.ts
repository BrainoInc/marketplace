/** The contract version Braino implements for every public plugin capability. */
export declare const PLUGIN_CAPABILITY_CONTRACT_VERSIONS: {
    readonly "source.pull": 1;
    readonly "event.receive": 1;
    readonly "email.send": 1;
    readonly "team_chat.connect": 1;
    readonly "team_chat.send": 1;
    readonly "embedding.embed": 1;
    readonly "chat.complete": 1;
    readonly "scm.request": 1;
    readonly "scm.check.publish": 1;
    readonly "scm.review.reject": 1;
};
export declare const PLUGIN_CAPABILITIES: readonly PluginCapabilityName[];
export type PluginCapabilityName = keyof typeof PLUGIN_CAPABILITY_CONTRACT_VERSIONS;
export type PluginCapabilityContracts = Readonly<Partial<Record<PluginCapabilityName, number>>>;
