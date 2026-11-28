self.addEventListener("notificationclick", event => {
  event.notification.close();
  const root = self.registration.scope;
  event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(async clients=>{
    const page = clients.find(client=>client.url.startsWith(root));
    return page ? page.focus() : self.clients.openWindow(root);
  }));
});
