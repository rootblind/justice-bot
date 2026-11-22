/*
    Administrators and above can give strikes to staff members that are doing something bad
    strikes are the warnings for staff members
    if a staff member gains too many strikes, they will be downgraded or even removed
 */


import {
    ActionRowBuilder,
    APIEmbedField,
    APISelectMenuOption,
    ButtonBuilder,
    ButtonStyle,
    ComponentType,
    EmbedBuilder,
    GuildMember,
    MessageFlags,
    PermissionFlagsBits,
    RestOrArray,
    Role,
    SlashCommandBuilder,
    StringSelectMenuBuilder
} from "discord.js";
import { ChatCommand } from "../../Interfaces/command.js";
import { fetchGuildMember, fetchStaffRole, message_collector } from "../../utility_modules/discord_helpers.js";
import { embed_error, embed_message } from "../../utility_modules/embed_builders.js";
import { duration_timestamp, duration_to_milliseconds, duration_to_seconds } from "../../utility_modules/utility_methods.js";
import { strike_handler } from "../../Systems/components/staff_strike_handler.js";
import { errorLogHandle } from "../../utility_modules/error_logger.js";
import StaffStrikeRepo from "../../Repositories/staffstrike.js";
import { StaffStrike, StrikeRule } from "../../Interfaces/database_types.js";

const strikeCommand: ChatCommand = {
    data: new SlashCommandBuilder()
        .setName("strike")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .setDescription("Strike one of your staff members.")
        .addSubcommand(subcommand =>
            subcommand.setName("apply")
                .setDescription("Apply a strike.")
                .addUserOption(option =>
                    option.setName("target")
                        .setDescription("The targeted staff member.")
                        .setRequired(true)
                )
                .addStringOption(option =>
                    option.setName("duration")
                        .setDescription("The duration of the strike.")
                        .setRequired(true)
                        .setMinLength(2)
                        .setMaxLength(3)
                )
                .addStringOption(option =>
                    option.setName("reason")
                        .setDescription("The reason of the strike.")
                        .setRequired(true)
                        .setMinLength(4)
                        .setMaxLength(520)
                )
        )
        .addSubcommand(subcommand =>
            subcommand.setName("list")
                .setDescription("List the strikes of a staff member")
                .addUserOption(option =>
                    option.setName("target")
                        .setRequired(true)
                        .setDescription("The member to list strikes about.")
                )
        )
        .toJSON(),
    metadata: {
        cooldown: 3,
        userPermissions: [PermissionFlagsBits.Administrator],
        botPermissions: [PermissionFlagsBits.Administrator],
        group: "moderation",
        category: "Administrator",
        scope: "guild"
    },
    async execute(interaction, client) {
        const admin = interaction.member as GuildMember;
        const guild = admin.guild;
        const options = interaction.options;
        const subcommand = options.getSubcommand();
        const targetUser = options.getUser("target", true);
        const targetMember = await fetchGuildMember(guild, targetUser.id);

        if (!targetMember) {
            await interaction.reply({
                embeds: [
                    embed_message("Red", "You can't strike users that are not members of your staff.", "Invalid target")
                ],
                flags: MessageFlags.Ephemeral
            });
            return;
        }

        const staffRole = await fetchStaffRole(client!, guild) as Role; // guaranteed inside interactionCreate
        if (!targetMember.roles.cache.has(staffRole.id)) {
            await interaction.reply({
                embeds: [
                    embed_message("Red", "The targeted member doesn't have the server staff role assigned.", "Invalid target")
                ],
                flags: MessageFlags.Ephemeral
            });
            return;
        }

        switch (subcommand) {
            case "apply": {
                const clientMember = await guild.members.fetchMe();
                if (targetMember.roles.highest.position >= clientMember.roles.highest.position) {
                    await interaction.reply({
                        embeds: [
                            embed_message("Red", "The client lacks permission to strike the targeted staff member.")
                        ],
                        flags: MessageFlags.Ephemeral
                    });
                    return;
                }
                if (targetMember.roles.highest.position >= admin.roles.highest.position) {
                    await interaction.reply({
                        embeds: [embed_message("Red", "You lack permission to strike the targeted staff member.")]
                    });
                    return;
                }

                const durationRegex = /^(\d+)([d,w,y])$/;
                const duration = options.getString("duration", true);
                const expiresTimestamp = duration_timestamp(duration);

                if (!durationRegex.test(duration) || !expiresTimestamp) {
                    await interaction.reply({
                        embeds: [
                            embed_message(
                                "Red",
                                "The duration format is invalid.\n Provide a duration that respects the format: " +
                                "<number: 1-99>< d | w | y >"
                            )
                        ],
                        flags: MessageFlags.Ephemeral
                    });
                    return;
                }

                if (duration_to_seconds(duration)! < duration_to_seconds("1d")!) {
                    await interaction.reply({
                        embeds: [
                            embed_message("Red", "The strike duration must last at least one day (1d).")
                        ],
                        flags: MessageFlags.Ephemeral
                    });
                    return;
                }

                await interaction.deferReply();
                const reason = options.getString("reason", true);
                try {
                    await strike_handler(
                        admin,
                        targetMember,
                        {
                            striked: targetMember.id,
                            striker: admin.id,
                            guild: guild.id,
                            reason: reason,
                            expires: `${expiresTimestamp}`
                        }
                    );

                    await interaction.editReply({
                        embeds: [
                            embed_message("Green", `${targetMember} was sanctioned with a strike.`)
                                .setFields(
                                    {
                                        name: "Reason",
                                        value: reason
                                    },
                                    {
                                        name: "Expires",
                                        value: `<t:${expiresTimestamp}:R>`
                                    }
                                )
                        ]
                    });
                } catch (error) {
                    if (error instanceof Error) {
                        await interaction.editReply({
                            embeds: [embed_error(error.message)]
                        });
                    } else {
                        await errorLogHandle(error);
                    }
                }

                break;
            }
            case "list": {
                const embedList = new EmbedBuilder()
                    .setColor("Aqua")
                    .setAuthor({
                        name: `${targetMember.user.username}'s strike list`,
                        iconURL: targetMember.displayAvatarURL()
                    });

                const staffMemberStrikesList = await StaffStrikeRepo.getGuildMemberStrikes(guild.id, targetMember.id);
                if (staffMemberStrikesList.length === 0) {
                    await interaction.reply({
                        embeds: [
                            embedList.setDescription(`${targetMember} doesn't have any active strikes.`)
                        ]
                    });
                    return;
                }

                await interaction.deferReply();

                const nextRuleRow = await StaffStrikeRepo.fetchNextTriggeringRule(
                    guild.id,
                    staffMemberStrikesList.length
                );

                const updateEmbed = (
                    nextRule: StrikeRule | null,
                    strikes: (StaffStrike & { id: number })[],
                    embed: EmbedBuilder
                ) => {
                    if (nextRule) {
                        embed.setDescription(
                            `Next rule strikes: \`${strikes.length} / ${nextRule.strikecount}\`
                        Punishment: ${nextRule.punishment}`
                        );
                    }

                    const strikeFields: RestOrArray<APIEmbedField> =
                        strikes.map(row => {
                            return {
                                name: `ID [${row.id}]`,
                                value: `**Expires**: <t:${row.expires}:R>
                            **Striker**: <@${row.striker}>
                            **Reason**:\n${row.reason}`
                            }
                        });

                    embed.addFields(strikeFields);
                }

                updateEmbed(nextRuleRow, staffMemberStrikesList, embedList);

                const clearButton = new ButtonBuilder()
                    .setCustomId("clear-button")
                    .setLabel("Clear list")
                    .setStyle(ButtonStyle.Danger)

                const removeButton = new ButtonBuilder()
                    .setCustomId("remove-button")
                    .setStyle(ButtonStyle.Danger)
                    .setLabel("Remove Strike")

                await interaction.editReply({
                    embeds: [embedList],
                    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(clearButton, removeButton)]
                });

                const reply = await interaction.fetchReply();
                const buttonCollector = await message_collector<ComponentType.Button>(
                    reply,
                    {
                        componentType: ComponentType.Button,
                        filter: (i) => i.user.id === admin.id,
                        time: duration_to_milliseconds("5m")!
                    },
                    async (buttonInteraction) => {
                        if (buttonInteraction.customId === "clear-button") {
                            await StaffStrikeRepo.clearStrikedEntries(guild.id, targetMember.id);
                            await reply.edit({
                                embeds: [
                                    embed_message("Aqua", `${targetMember} doesn't have any active strikes.`)
                                        .setAuthor({ name: `${targetMember.user.username}'s strike list` })
                                ]
                            });
                            await buttonInteraction.reply({
                                embeds: [
                                    embed_message("Green", "Strike list cleared.")
                                ],
                                flags: MessageFlags.Ephemeral
                            });
                            buttonCollector.stop();
                        } else if (buttonInteraction.customId === "remove-button") {
                            const strikeList = await StaffStrikeRepo.getGuildMemberStrikes(guild.id, targetMember.id);
                            const MAX_SELECT_OPTIONS = 25;
                            const selectOptions: RestOrArray<APISelectMenuOption> =
                                strikeList
                                    .slice(0, MAX_SELECT_OPTIONS)
                                    .map(row => {
                                        return {
                                            label: `ID ${row.id}`,
                                            value: `${row.id}`
                                        }
                                    });

                            const selectMenu = new StringSelectMenuBuilder()
                                .setCustomId("select-remove")
                                .setPlaceholder("Select the strikes you want to remove by ID.")
                                .setMinValues(1)
                                .setMaxValues(selectOptions.length)
                                .addOptions(selectOptions);

                            await reply.edit({
                                components: [
                                    new ActionRowBuilder<StringSelectMenuBuilder>()
                                        .addComponents(selectMenu)
                                ]
                            });
                            await buttonInteraction.reply({
                                embeds: [
                                    embed_message("Green", "Select the strike id(s) you want to remove.")
                                ],
                                flags: MessageFlags.Ephemeral
                            });

                        }
                    },
                    async () => {
                        try {
                            await reply.edit({ components: [] });
                        } catch {/* do nothing */ }
                    }
                );

                const selectCollector = await message_collector<ComponentType.StringSelect>(
                    reply,
                    {
                        componentType: ComponentType.StringSelect,
                        filter: (i) => i.user.id === admin.id,
                        time: duration_to_milliseconds("5m")!
                    },
                    async (selectInteraction) => {
                        await StaffStrikeRepo.removeStrikesByIds(guild.id, selectInteraction.values);
                        await selectInteraction.deferReply({ flags: MessageFlags.Ephemeral });

                        const strikesData = await StaffStrikeRepo.getGuildMemberStrikes(guild.id, targetMember.id);
                        const nextRule = await StaffStrikeRepo.fetchNextTriggeringRule(guild.id, strikesData.length);

                        const embed = new EmbedBuilder()
                            .setColor("Aqua")
                            .setAuthor({
                                name: `${targetMember.user.username}'s strike list`,
                                iconURL: targetMember.displayAvatarURL()
                            });

                        const components: ActionRowBuilder<ButtonBuilder>[] = [];
                        if (strikesData.length === 0) {
                            embedList.setDescription(`${targetMember} doesn't have any active strikes.`);
                            selectCollector.stop();
                        } else {
                            components.push(
                                new ActionRowBuilder<ButtonBuilder>()
                                    .addComponents(clearButton, removeButton)
                            );

                            updateEmbed(nextRule, strikesData, embed);
                        }

                        await reply.edit({
                            embeds: [embed],
                            components: [...components]
                        });
                        await selectInteraction.editReply({
                            embeds: [
                                embed_message(
                                    "Green",
                                    `The following id(s) were removed: \`${selectInteraction.values.join(", ")}\``
                                )
                            ]
                        });
                    },
                    async () => {
                        try {
                            await reply.edit({ components: [] });
                        } catch {/* do nothing */ }
                    }
                )
                break;
            }
        }
    }
}

export default strikeCommand;