FROM python:3.12-slim

# LightGBM requires OpenMP runtime shared library on Debian slim images
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

RUN useradd -m -u 1000 user
WORKDIR /app

COPY backend/requirements.prod.txt ./backend/requirements.prod.txt
RUN pip install --no-cache-dir -r backend/requirements.prod.txt

COPY backend ./backend
COPY online_shoppers_intention.csv ./online_shoppers_intention.csv

RUN chown -R user:user /app
USER user

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=7860

EXPOSE 7860

CMD ["sh", "-c", "uvicorn backend.api.main:app --host 0.0.0.0 --port ${PORT:-7860}"]
