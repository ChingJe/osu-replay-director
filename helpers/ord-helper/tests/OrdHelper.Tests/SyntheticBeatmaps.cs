using System.Globalization;
using System.Text;

namespace OrdHelper.Tests;

/// <summary>Small <c>.osu</c> files made at test time; nothing here is a third-party asset.</summary>
internal static class SyntheticBeatmaps
{
    /// <summary>
    /// A beatmap at 180 BPM: <paramref name="groups"/> groups of three circles (jumps across the
    /// playfield) followed by a slider with two ticks and one repeat, then a spinner. Each group
    /// has 4 objects and 8 combo (3 circles; slider head, 2 ticks, repeat, tail), the spinner 1.
    /// </summary>
    public static string Jumps(int groups = 12, int mode = 0, double overallDifficulty = 8, double approachRate = 9)
    {
        const double beat = 1000.0 / 3; // 180 BPM
        var objects = new List<string>();
        double time = 1000;
        for (var group = 0; group < groups; group++)
        {
            for (var i = 0; i < 3; i++)
            {
                var x = (group + i) % 2 == 0 ? 64 : 448;
                var y = 64 + 128 * i;
                objects.Add(Invariant($"{x},{y},{(int)time},{(i == 0 ? 5 : 1)},0,0:0:0:0:"));
                time += beat / 2;
            }
            // 240 px at SliderMultiplier 1.6 lasts 1.5 beats (500 ms); ticks every beat; one repeat.
            objects.Add(Invariant($"100,300,{(int)time},2,0,L|340:300,2,240"));
            time += beat * 3 + beat;
        }
        objects.Add(Invariant($"256,192,{(int)time},12,0,{(int)(time + 1500)},0:0:0:0:"));
        return File(mode, overallDifficulty, approachRate, objects);
    }

    /// <summary>The number of hit objects of <see cref="Jumps"/>.</summary>
    public static int JumpsObjects(int groups = 12) => groups * 4 + 1;

    /// <summary>The maximum combo of <see cref="Jumps"/>.</summary>
    public static int JumpsMaxCombo(int groups = 12) => groups * 8 + 1;

    /// <summary>A beatmap without hit objects.</summary>
    public static string Empty() => File(0, 8, 9, []);

    private static string File(int mode, double overallDifficulty, double approachRate, IEnumerable<string> hitObjects)
    {
        var text = new StringBuilder();
        text.Append("osu file format v14\n\n");
        text.Append(Invariant($"[General]\nAudioFilename: audio.mp3\nMode: {mode}\nStackLeniency: 0.7\n\n"));
        text.Append("[Metadata]\nTitle:Synthetic\nArtist:Test\nCreator:Test\nVersion:Test\n\n");
        text.Append(Invariant($"[Difficulty]\nHPDrainRate:5\nCircleSize:4\nOverallDifficulty:{overallDifficulty}\nApproachRate:{approachRate}\nSliderMultiplier:1.6\nSliderTickRate:1\n\n"));
        text.Append("[TimingPoints]\n0,333.333333333333,4,2,0,60,1,0\n\n");
        text.Append("[HitObjects]\n");
        foreach (var line in hitObjects)
            text.Append(line).Append('\n');
        return text.ToString();
    }

    private static string Invariant(FormattableString text) => text.ToString(CultureInfo.InvariantCulture);
}
