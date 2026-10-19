using System.Globalization;
using Realms;

namespace OrdHelper.Lazer;

/// <summary>
/// Reads properties of dynamic Realm objects by name. Values are read through
/// <see cref="RealmValue"/> so that a property lazer changes between nullable and not, or
/// between number widths, still reads (the schema check only looks at the broad kind).
/// </summary>
internal static class RealmValues
{
    private static RealmValue Value(IRealmObjectBase owner, string name) => owner.DynamicApi.Get<RealmValue>(name);

    public static string? String(IRealmObjectBase owner, string name)
    {
        var value = Value(owner, name);
        return value.Type == RealmValueType.String ? value.AsString() : null;
    }

    public static long Integer(IRealmObjectBase owner, string name, long fallback)
    {
        var value = Value(owner, name);
        return value.Type == RealmValueType.Int ? value.AsInt64() : fallback;
    }

    /// <summary>
    /// The number, or <paramref name="fallback"/> when it is not set or not finite (JSON has no
    /// NaN or infinity; lazer stores, for example, an infinite BPM for a beat length of 0).
    /// </summary>
    public static double Number(IRealmObjectBase owner, string name, double fallback)
    {
        var value = Value(owner, name);
        var number = value.Type switch
        {
            RealmValueType.Double => value.AsDouble(),
            // The shortest text of the float, so 4.2f reads as 4.2 rather than 4.199999809265137.
            RealmValueType.Float => double.Parse(value.AsFloat().ToString("R", CultureInfo.InvariantCulture), CultureInfo.InvariantCulture),
            RealmValueType.Int => value.AsInt64(),
            _ => fallback,
        };
        return double.IsFinite(number) ? number : fallback;
    }

    public static bool Bool(IRealmObjectBase owner, string name)
    {
        var value = Value(owner, name);
        return value.Type == RealmValueType.Bool && value.AsBool();
    }

    /// <summary>Milliseconds since the Unix epoch, or 0 when the date is not set.</summary>
    public static long Date(IRealmObjectBase owner, string name)
    {
        var value = Value(owner, name);
        return value.Type == RealmValueType.Date ? value.AsDate().ToUnixTimeMilliseconds() : 0;
    }

    /// <summary>The GUID in its usual lower-case form, or an empty string when it is not set.</summary>
    public static string Guid(IRealmObjectBase owner, string name)
    {
        var value = Value(owner, name);
        return value.Type == RealmValueType.Guid ? value.AsGuid().ToString("D") : "";
    }

    /// <summary>The linked (or embedded) object, or null.</summary>
    public static IRealmObjectBase? Object(IRealmObjectBase owner, string name)
    {
        var value = Value(owner, name);
        return value.Type == RealmValueType.Object ? value.AsIRealmObject() : null;
    }

    public static IEnumerable<IRealmObjectBase> List(IRealmObjectBase owner, string name) =>
        owner.DynamicApi.GetList<RealmValue>(name)
            .Where(item => item.Type == RealmValueType.Object)
            .Select(item => item.AsIRealmObject());
}
