/**
 * Lets the thread handle its events, timers and messages before the code goes on: a page also
 * draws. The code goes on in a message event, which waits behind the tasks already queued. (Not a
 * timer: timers nested more than five deep are held back to 4 ms each. Not `scheduler.yield`: its
 * continuation is put before the queued tasks of its priority, so a loop that yields every few
 * milliseconds with it keeps timers and messages waiting.)
 */
export function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}
