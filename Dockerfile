# صورة تشغيل «نبض الاستجابة» — Node 22، مستخدم غير جذري، بلا أدوات بناء
FROM node:22-alpine
ENV NODE_ENV=production APP_MODE=production PORT=8080 HOST=0.0.0.0
WORKDIR /app
COPY package.json ./
# pg مطلوبة فقط مع PostgreSQL (اعتمادية اختيارية)
RUN npm install --omit=dev --no-audit --no-fund && node -e "require.resolve('pg')" && npm cache clean --force
COPY server ./server
COPY public ./public
COPY templates ./templates
COPY docs ./docs
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
CMD ["node", "server/index.js"]
