// The panel's own Oxide plugin. Oxide's console commands (oxide.show, oxide.grant…) answer in
// text meant for people, and their answers go to the server log, so reading permissions with them
// would flood the console. This plugin answers the panel in JSON instead, only over the server
// console (RCON), and only through `arg.ReplyWith`, which stays out of the log.
//
// It is written to oxide/plugins/RustPanel.cs when the permissions page is used (see
// PermissionsService.ensureBridge) and hidden from the installed-plugins list. Bump the version in
// [Info] when changing it: the panel rewrites the file when the text differs.
//
// Keep `${` and backticks out of the C# below: this is a template string.

export const BRIDGE_NAME = 'RustPanel';
export const BRIDGE_TITLE = 'Rust Panel';

export const BRIDGE_SOURCE = String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using Newtonsoft.Json;
using Oxide.Core.Libraries;
using Oxide.Core.Plugins;

namespace Oxide.Plugins
{
    [Info("Rust Panel", "Rust Panel", "1.0.0")]
    [Description("Lets Rust Panel read and change Oxide groups and permissions. Answers the server console only.")]
    public class RustPanel : RustPlugin
    {
        private class Change
        {
            public string action;
            public string target;
            public string name;
            public string group;
            public string[] permissions;
            public string title;
            public bool setParent;
            public string parent;
        }

        [ConsoleCommand("rustpanel.permissions")]
        private void ReadPermissions(ConsoleSystem.Arg arg)
        {
            if (arg.Connection != null) return;
            arg.ReplyWith(JsonConvert.SerializeObject(Snapshot()));
        }

        [ConsoleCommand("rustpanel.change")]
        private void ApplyChange(ConsoleSystem.Arg arg)
        {
            if (arg.Connection != null) return;
            Change change;
            try
            {
                string json = Encoding.UTF8.GetString(Convert.FromBase64String(arg.GetString(0, "")));
                change = JsonConvert.DeserializeObject<Change>(json);
            }
            catch (Exception)
            {
                change = null;
            }
            string error = change == null ? "bad_request" : Apply(change);
            arg.ReplyWith(JsonConvert.SerializeObject(new Dictionary<string, object> { { "ok", error == null }, { "error", error } }));
        }

        private Dictionary<string, object> Snapshot()
        {
            Dictionary<string, string> titles = new Dictionary<string, string>();
            foreach (Plugin plugin in plugins.GetAll())
            {
                if (plugin != null && !string.IsNullOrEmpty(plugin.Name)) titles[plugin.Name.ToLower()] = plugin.Title;
            }

            List<object> perms = new List<object>();
            foreach (string perm in permission.GetPermissions())
            {
                int dot = perm.IndexOf('.');
                string title;
                titles.TryGetValue(dot > 0 ? perm.Substring(0, dot) : perm, out title);
                perms.Add(new Dictionary<string, object> { { "name", perm }, { "plugin", title } });
            }

            HashSet<string> ids = new HashSet<string>();
            List<object> groups = new List<object>();
            foreach (string group in permission.GetGroups())
            {
                GroupData data = permission.GetGroupData(group);
                List<string> members = new List<string>();
                foreach (string entry in permission.GetUsersInGroup(group))
                {
                    string id = IdOf(entry);
                    if (id.Length == 0) continue;
                    members.Add(id);
                    ids.Add(id);
                }
                groups.Add(new Dictionary<string, object>
                {
                    { "name", group },
                    { "title", data != null ? data.Title : group },
                    { "rank", data != null ? data.Rank : 0 },
                    { "parent", data != null && !string.IsNullOrEmpty(data.ParentGroup) ? data.ParentGroup : null },
                    { "permissions", permission.GetGroupPermissions(group, false) },
                    { "members", members },
                });
            }

            foreach (string perm in permission.GetPermissions())
            {
                foreach (string entry in permission.GetPermissionUsers(perm))
                {
                    string id = IdOf(entry);
                    if (id.Length > 0) ids.Add(id);
                }
            }

            List<object> users = new List<object>();
            foreach (string id in ids)
            {
                UserData data = permission.GetUserData(id);
                users.Add(new Dictionary<string, object>
                {
                    { "id", id },
                    { "name", data.LastSeenNickname },
                    { "groups", data.Groups.ToArray() },
                    { "permissions", data.Perms.ToArray() },
                });
            }

            return new Dictionary<string, object> { { "permissions", perms }, { "groups", groups }, { "users", users } };
        }

        // Oxide lists users as "76561198000000000 (Name)" or "76561198000000000(Name)".
        private static string IdOf(string entry)
        {
            int bracket = entry.IndexOf('(');
            return (bracket >= 0 ? entry.Substring(0, bracket) : entry).Trim();
        }

        private string Apply(Change c)
        {
            switch (c.action)
            {
                case "grant":
                case "revoke":
                {
                    if (c.permissions == null || string.IsNullOrEmpty(c.name)) return "bad_request";
                    foreach (string perm in c.permissions)
                    {
                        if (!permission.PermissionExists(perm, null)) return "no_permission";
                    }
                    bool grant = c.action == "grant";
                    if (c.target == "group")
                    {
                        if (!permission.GroupExists(c.name)) return "no_group";
                        foreach (string perm in c.permissions)
                        {
                            if (grant) permission.GrantGroupPermission(c.name, perm, null);
                            else permission.RevokeGroupPermission(c.name, perm);
                        }
                        return null;
                    }
                    if (c.target == "user")
                    {
                        foreach (string perm in c.permissions)
                        {
                            if (grant) permission.GrantUserPermission(c.name, perm, null);
                            else permission.RevokeUserPermission(c.name, perm);
                        }
                        return null;
                    }
                    return "bad_request";
                }
                case "createGroup":
                {
                    if (string.IsNullOrEmpty(c.group)) return "bad_request";
                    if (permission.GroupExists(c.group)) return "group_exists";
                    if (!permission.CreateGroup(c.group, string.IsNullOrEmpty(c.title) ? c.group : c.title, 0)) return "bad_request";
                    if (!string.IsNullOrEmpty(c.parent) && !permission.SetGroupParent(c.group, c.parent)) return "bad_parent";
                    return null;
                }
                case "updateGroup":
                {
                    if (!permission.GroupExists(c.group)) return "no_group";
                    if (c.title != null) permission.SetGroupTitle(c.group, c.title);
                    if (c.setParent && !permission.SetGroupParent(c.group, c.parent ?? "")) return "bad_parent";
                    return null;
                }
                case "removeGroup":
                {
                    if (!permission.GroupExists(c.group)) return "no_group";
                    return permission.RemoveGroup(c.group) ? null : "bad_request";
                }
                case "addMember":
                case "removeMember":
                {
                    if (string.IsNullOrEmpty(c.name)) return "bad_request";
                    if (!permission.GroupExists(c.group)) return "no_group";
                    if (c.action == "addMember") permission.AddUserGroup(c.name, c.group);
                    else permission.RemoveUserGroup(c.name, c.group);
                    return null;
                }
            }
            return "bad_request";
        }
    }
}
`;
