FROM nginx:alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY robots.txt /usr/share/nginx/html/robots.txt
COPY 20-funis /usr/share/nginx/html/20-funis
COPY 20-formas-de-vender /usr/share/nginx/html/20-formas-de-vender
COPY check-in /usr/share/nginx/html/check-in
RUN mkdir -p /etc/nginx/previa

# A página tem marcadores __ASSIM__ para dados que ainda faltam (checkout,
# WhatsApp, CNPJ...). Imagem de produção não sobe com marcador sobrando.
# Para a prévia: docker build --build-arg PREVIA=1 .
ARG PREVIA=0
RUN if [ "$PREVIA" != "1" ]; then \
      pend=$(find /usr/share/nginx/html -name '*.html' -exec grep -ho '__[A-Z_]*__' {} + | sort -u); \
      if [ -n "$pend" ]; then echo "ERRO: marcadores pendentes:"; echo "$pend"; exit 1; fi; \
    fi

RUN nginx -t
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
