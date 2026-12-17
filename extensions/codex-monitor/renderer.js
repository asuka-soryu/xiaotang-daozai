codexPlus.extension(ctx => {
  const start = () => ctx.backend.call('start').catch(error => ctx.fail(error));
  start();
  ctx.setInterval(start, 30000);
});
