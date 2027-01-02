using OrdHelper.Protocol;
using Realms.Schema;

namespace OrdHelper.Lazer;

/// <summary>Compares a database's schema with <see cref="RequiredSchema"/>.</summary>
internal static class SchemaInspector
{
    /// <summary>
    /// The schema summary (every class with its sorted property names, and the properties of the
    /// required classes the reader does not use) and the problems that keep the index from being
    /// read: missing classes or properties, or properties of another kind.
    /// </summary>
    public static (LazerSchemaSummary Summary, IReadOnlyList<string> Problems) Inspect(RealmSchema schema)
    {
        var classes = new SortedDictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal);
        foreach (var objectSchema in schema)
            classes[objectSchema.Name] = objectSchema.Select(p => p.Name).Order(StringComparer.Ordinal).ToList();

        var problems = new List<string>();
        var unknown = new List<string>();
        foreach (var (className, required) in RequiredSchema.Classes)
        {
            if (!schema.TryFindObjectSchema(className, out var objectSchema) || objectSchema is null)
            {
                problems.Add($"{className} (class)");
                continue;
            }
            foreach (var property in required.Where(p => !p.Optional))
            {
                if (!objectSchema.TryFindProperty(property.Name, out var found))
                    problems.Add($"{className}.{property.Name}");
                else if (!Matches(found, property))
                    problems.Add($"{className}.{property.Name} (expected {Describe(property)}, found {found.Type})");
            }
            var names = required.Select(p => p.Name).ToHashSet(StringComparer.Ordinal);
            unknown.AddRange(objectSchema.Where(p => !names.Contains(p.Name)).Select(p => $"{className}.{p.Name}"));
        }
        unknown.Sort(StringComparer.Ordinal);
        return (new LazerSchemaSummary(classes, unknown), problems);
    }

    /// <summary>Whether the database has the property <paramref name="name"/> as the reader expects it.</summary>
    public static bool Has(RealmSchema schema, string className, string name) =>
        schema.TryFindObjectSchema(className, out var objectSchema)
        && objectSchema!.TryFindProperty(name, out var found)
        && Matches(found, RequiredSchema.Classes[className].Single(p => p.Name == name));

    private static bool Matches(Property found, RequiredProperty required)
    {
        var type = found.Type & ~PropertyType.Nullable;
        var collection = type & (PropertyType.Array | PropertyType.Set | PropertyType.Dictionary);
        var element = type & ~(PropertyType.Array | PropertyType.Set | PropertyType.Dictionary);
        return required.Kind switch
        {
            PropertyKind.Integer => collection == 0 && element == PropertyType.Int,
            PropertyKind.Float => collection == 0 && element is PropertyType.Float or PropertyType.Double,
            PropertyKind.Bool => collection == 0 && element == PropertyType.Bool,
            PropertyKind.String => collection == 0 && element == PropertyType.String,
            PropertyKind.Date => collection == 0 && element == PropertyType.Date,
            PropertyKind.Guid => collection == 0 && element == PropertyType.Guid,
            PropertyKind.Object => collection == 0 && element == PropertyType.Object && found.ObjectType == required.Target,
            PropertyKind.List => collection == PropertyType.Array && element == PropertyType.Object && found.ObjectType == required.Target,
            _ => false,
        };
    }

    private static string Describe(RequiredProperty property) => property.Kind switch
    {
        PropertyKind.Object => $"link to {property.Target}",
        PropertyKind.List => $"list of {property.Target}",
        _ => property.Kind.ToString().ToLowerInvariant(),
    };
}
