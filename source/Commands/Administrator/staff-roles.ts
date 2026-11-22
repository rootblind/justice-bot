import { Collection, EmbedBuilder, GuildMember, MessageFlags, PermissionFlagsBits, Role, SlashCommandBuilder } from "discord.js";
import { ChatCommand } from "../../Interfaces/command.js";
import { embed_message } from "../../utility_modules/embed_builders.js";
import { fetchGuildRole, fetchStaffRole, isRoleTargetable } from "../../utility_modules/discord_helpers.js";
import StaffRolesRepo from "../../Repositories/staffroles.js";

const staffRolesCommand: ChatCommand = {
    data: new SlashCommandBuilder()
        .setName("staff-roles")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .setDescription("Declare the staff roles of the server.")
        .addSubcommand(subcommand =>
            subcommand.setName("set")
                .setDescription("Define a role as a staff role.")
                .addRoleOption(option =>
                    option.setName("role")
                        .setDescription("Role position in role list is taken into account.")
                        .setRequired(true)
                )
                .addStringOption(option =>
                    option.setName("role-type")
                        .setDescription("The type of the staff role. Ex: moderator")
                        .setRequired(true)
                        .setMinLength(3)
                        .setMaxLength(100)
                )
        )
        .addSubcommand(subcommand =>
            subcommand.setName("remove-role")
                .setDescription("Remove a role defined as staff.")
                .addRoleOption(option =>
                    option.setName("role")
                        .setDescription("The target staff role.")
                        .setRequired(true)
                )
        )
        .addSubcommand(subcommand =>
            subcommand.setName("remove-type")
                .setDescription("Remove all roles from the specified type")
                .addStringOption(option =>
                    option.setName("role-type")
                        .setDescription("The targeted role type.")
                        .setRequired(true)
                        .setMinLength(3)
                        .setMaxLength(100)
                )
        )
        .addSubcommand(subcommand =>
            subcommand.setName("list")
                .setDescription("List the current staff role types and their assigned roles.")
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

        // guild owner permission
        if (guild.ownerId !== admin.id) {
            await interaction.reply({
                embeds: [
                    embed_message("Red", `Only <@${guild.ownerId}> as guild owner can run this command.`)
                ],
                flags: MessageFlags.Ephemeral
            });
            return;
        }

        const clientMember = await guild.members.fetchMe();

        const options = interaction.options;
        const subcommand = options.getSubcommand();

        switch (subcommand) {
            case "set": {
                const role = options.getRole("role", true) as Role;
                if (!isRoleTargetable(role, admin, clientMember)) {
                    await interaction.reply({
                        embeds: [
                            embed_message("Red", "This role is not targetable.")
                        ],
                        flags: MessageFlags.Ephemeral
                    });
                    return;
                }

                const roleType = options.getString("role-type", true).toLowerCase();
                const roleTypePattern = /^[a-zA-Z]+(?: [a-zA-Z]+)*$/;

                if (!roleTypePattern.test(roleType)) {
                    await interaction.reply({
                        embeds: [
                            embed_message("Red", "The role type can only contain letters and spaces between words.")
                        ],
                        flags: MessageFlags.Ephemeral
                    });
                    return;
                }

                await StaffRolesRepo.upsert(
                    guild.id,
                    role.id,
                    roleType,
                    role.position
                );

                await interaction.reply({
                    embeds: [
                        embed_message("Green", `${role} was declared under the ${roleType} type.`)
                    ],
                    flags: MessageFlags.Ephemeral
                });

                break;
            }
            case "remove-role": {
                const role = options.getRole("role", true) as Role;
                if (!isRoleTargetable(role, admin, clientMember)) {
                    await interaction.reply({
                        embeds: [
                            embed_message("Red", "This role is not targetable.")
                        ],
                        flags: MessageFlags.Ephemeral
                    });
                    return;
                }

                const staffRoleRow = await StaffRolesRepo.getByRoleId(guild.id, role.id);
                if (!staffRoleRow) {
                    await interaction.reply({
                        embeds: [
                            embed_message("Red", "The role targeted is not in the system.")
                        ],
                        flags: MessageFlags.Ephemeral
                    });
                    return;
                }

                await StaffRolesRepo.deleteGuildRole(guild.id, role.id);
                await interaction.reply({
                    embeds: [
                        embed_message("Green", `${role} is no longer defined as a staff role.`)
                    ],
                    flags: MessageFlags.Ephemeral
                });

                break;
            }
            case "remove-type": {
                const roleType = options.getString("role-type", true).toLowerCase();
                const roleTypePattern = /^[a-zA-Z]+(?: [a-zA-Z]+)*$/;

                if (!roleTypePattern.test(roleType)) {
                    await interaction.reply({
                        embeds: [
                            embed_message("Red", "The role type can only contain letters and spaces between words.")
                        ],
                        flags: MessageFlags.Ephemeral
                    });
                    return;
                }

                const rolesList = await StaffRolesRepo.getGuildRolesByType(guild.id, roleType);
                if (rolesList.length === 0) {
                    await interaction.reply({
                        embeds: [
                            embed_message("Red", `There is no role under the ${roleType} type declared.`)
                        ],
                        flags: MessageFlags.Ephemeral
                    });
                    return;
                }

                await StaffRolesRepo.deleteGuildRolesByType(guild.id, roleType);
                await interaction.reply({
                    embeds: [
                        embed_message("Green", `${roleType} type has been deleted. All roles under this type were forgotten.`)
                    ],
                    flags: MessageFlags.Ephemeral
                });

                break;
            }
            case "list": {
                const guildRows = await StaffRolesRepo.getGuildRoles(guild.id);
                if (guildRows.length === 0) {
                    await interaction.reply({
                        embeds: [
                            embed_message("Aqua", "No roles were declared.", "Empty configuration")
                        ]
                    });
                    return;
                }

                await interaction.deferReply();

                const staffRole = await fetchStaffRole(client!, guild) as Role; // guaranteed by command group at interactionCreate 

                const listEmbed = new EmbedBuilder()
                    .setColor("Aqua")
                    .setAuthor({
                        name: `${guild.name} staff members`,
                        iconURL: guild.iconURL({ extension: "png" }) ?? ""
                    })
                    .setDescription(`The server role for staff: ${staffRole}`);

                const staffDict: Collection<string, Role[]> = new Collection();
                const results = await Promise.all(guildRows.map(row => fetchGuildRole(guild, row.role)));
                for (const [index, role] of results.entries()) {
                    if (!role) continue;
                    if (!guildRows[index]) continue;

                    const roleType = guildRows[index].roletype;
                    const roles = staffDict.get(roleType) ?? [];
                    roles.push(role);
                    staffDict.set(roleType, roles);
                }

                for (const [roleType, roles] of staffDict) {
                    let fieldString: string = "";
                    roles.forEach((r) => {
                        const membersString = r.members.map(m => m).join("\n") + "\n";
                        fieldString += `${r}:\n`;
                        if (membersString.length > 1) {
                            fieldString += `${membersString}`;
                        } else {
                            fieldString += "Empty role.\n\n";
                        }
                    });

                    listEmbed.addFields({
                        name: `${roleType.toUpperCase()}`,
                        value: fieldString,
                        inline: true
                    });
                }

                await interaction.editReply({ embeds: [listEmbed] });

                break;
            }
        }
    }
}

export default staffRolesCommand;