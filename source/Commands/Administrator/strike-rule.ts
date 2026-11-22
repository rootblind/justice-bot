import { EmbedBuilder, GuildMember, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { ChatCommand } from "../../Interfaces/command.js";
import { embed_message } from "../../utility_modules/embed_builders.js";
import StaffStrikeRepo from "../../Repositories/staffstrike.js";

const strikeRuleCommand: ChatCommand = {
    data: new SlashCommandBuilder()
        .setName("strike-rule")
        .setDescription("Manage automatic strike rules,")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand(subcommand =>
            subcommand.setName("set")
                .setDescription("Set a new rule.")
                .addNumberOption(option =>
                    option.setName("strikes")
                        .setDescription("The number of strikes to trigger this rule.")
                        .setRequired(true)
                        .setMinValue(1)
                        .setMaxValue(20)
                )
                .addStringOption(option =>
                    option.setName("punishment")
                        .setDescription("The type of punishment to be applied.")
                        .addChoices(
                            {
                                name: "Demote",
                                value: "demote"
                            },
                            {
                                name: "Kick",
                                value: "kick"
                            }
                        )
                        .setRequired(true)
                )
        )
        .addSubcommand(subcommand =>
            subcommand.setName("remove")
                .setDescription("Remove a strike rule.")
                .addNumberOption(option =>
                    option.setName("strikes")
                        .setDescription("The number of strikes that trigger the rule.")
                        .setMinValue(1)
                        .setMaxValue(20)
                        .setRequired(true)
                )
        )
        .addSubcommand(subcommand =>
            subcommand.setName("list")
                .setDescription("List the current configuration.")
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
    async execute(interaction) {
        const admin = interaction.member as GuildMember;
        const guild = admin.guild;

        // demand owner priviledges
        if (guild.ownerId !== admin.id) {
            await interaction.reply({
                embeds: [
                    embed_message("Red", `Only <@${guild.ownerId}> as guild owner can run this command.`)
                ],
                flags: MessageFlags.Ephemeral
            });
            return;
        }

        const options = interaction.options;
        const subcommand = options.getSubcommand();

        if (subcommand === "list") {
            const rulesData = await StaffStrikeRepo.getGuildStrikeRulesOrdered(guild.id);
            if (rulesData.length === 0) {
                await interaction.reply({
                    embeds: [
                        embed_message("Aqua", "You can set up a rule using `/strike-rule set`.", "The list is empty")
                    ]
                });
                return;
            }

            const embedList = new EmbedBuilder()
                .setColor("Aqua")
                .setAuthor({
                    name: `${guild.name} staff strike rules`,
                    iconURL: `${guild.iconURL()}`
                });

            rulesData.forEach(row => {
                embedList.addFields({
                    name: `Strikes [${row.strikecount}]`,
                    value: `Action: ${row.punishment}`
                });
            });

            await interaction.reply({ embeds: [embedList] });
            return;
        }

        const strikes = options.getNumber("strikes", true);
        const lookupRule = await StaffStrikeRepo.getStrikeRule(guild.id, strikes);

        switch (subcommand) {
            case "set": {
                if (lookupRule) {
                    await interaction.reply({
                        embeds: [
                            embed_message("Red", `A rule already exists for ${strikes} strikes.`)
                        ],
                        flags: MessageFlags.Ephemeral
                    });
                    return;
                }

                const punishment = options.getString("punishment", true) as "kick" | "demote";

                await StaffStrikeRepo.upsertStrikeRule(guild.id, strikes, punishment);

                await interaction.reply({
                    embeds: [
                        embed_message("Green", `At ${strikes} strikes the punishment applied is ${punishment}.`)
                    ]
                });
                break;
            }
            case "remove": {
                if (!lookupRule) {
                    await interaction.reply({
                        embeds: [
                            embed_message("Red", `No rule is triggered at ${strikes} strikes!`)
                        ],
                        flags: MessageFlags.Ephemeral
                    });
                    return;
                }

                await StaffStrikeRepo.deleteStrikeRule(guild.id, strikes);

                await interaction.reply({
                    embeds: [
                        embed_message("Green", `No rule will trigger at ${strikes} strikes anymore.`)
                    ]
                });
                break;
            }
        }
    }
}

export default strikeRuleCommand;