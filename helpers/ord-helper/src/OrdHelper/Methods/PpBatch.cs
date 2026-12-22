using System.Diagnostics;
using OrdHelper.Protocol;

namespace OrdHelper.Methods;

/// <summary>
/// Runs the items of a batch method (<c>pp.stars</c>, <c>pp.scores</c>) on several threads. An
/// item that fails gives an error in its place rather than failing the request; cancelling the
/// request stops the batch.
/// </summary>
internal static class PpBatch
{
    /// <summary>How long one item may take before it fails with TIME_LIMIT.</summary>
    internal static TimeSpan ItemTimeLimit { get; set; } = TimeSpan.FromSeconds(60);

    /// <summary>Progress is reported at most this often (and once at the end).</summary>
    private static readonly TimeSpan ProgressInterval = TimeSpan.FromMilliseconds(200);

    /// <summary>
    /// Computes every item; <paramref name="compute"/> gets the item and a token that ends at
    /// the item's time limit or when the request is cancelled.
    /// </summary>
    public static TResult[] Run<TItem, TResult>(
        IReadOnlyList<TItem> items,
        RequestContext context,
        string phase,
        Func<TItem, CancellationToken, TResult> compute,
        Func<PpItemError, TResult> fail)
    {
        var results = new TResult[items.Count];
        var done = 0;
        var reported = 0;
        var clock = Stopwatch.StartNew();
        var lastReport = TimeSpan.Zero;
        var progressGate = new Lock();
        var options = new ParallelOptions
        {
            CancellationToken = context.Cancellation,
            // Leave a core to the application, which keeps working while the helper computes.
            MaxDegreeOfParallelism = Math.Max(1, Environment.ProcessorCount - 1),
        };
        context.ReportProgress(0, items.Count, phase);
        Parallel.For(0, items.Count, options, index =>
        {
            results[index] = ComputeOne(items[index], context.Cancellation, compute, fail);
            var count = Interlocked.Increment(ref done);
            // Reported under the gate, so that the counts reach the application in order.
            lock (progressGate)
            {
                if (count <= reported || count == items.Count || clock.Elapsed - lastReport < ProgressInterval)
                    return;
                lastReport = clock.Elapsed;
                reported = count;
                context.ReportProgress(count, items.Count, phase);
            }
        });
        if (items.Count > 0)
            context.ReportProgress(items.Count, items.Count, phase);
        return results;
    }

    private static TResult ComputeOne<TItem, TResult>(
        TItem item,
        CancellationToken request,
        Func<TItem, CancellationToken, TResult> compute,
        Func<PpItemError, TResult> fail)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(request);
        limit.CancelAfter(ItemTimeLimit);
        try
        {
            return compute(item, limit.Token);
        }
        catch (OperationCanceledException) when (!request.IsCancellationRequested)
        {
            return fail(new PpItemError(HelperErrorCode.TimeLimit, $"The computation took longer than {ItemTimeLimit.TotalSeconds} s"));
        }
        catch (HelperException error)
        {
            return fail(new PpItemError(error.Code, error.Message));
        }
        catch (OutOfMemoryException error)
        {
            return fail(new PpItemError(HelperErrorCode.OutOfMemory, error.Message));
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            return fail(new PpItemError(HelperErrorCode.Internal, error.Message));
        }
    }
}
