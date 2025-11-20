# Use official Node image
FROM node:18

# Set working directory inside container
WORKDIR /app

# Copy package files first (better caching)
COPY package.json package-lock.json* ./

# Install dependencies
RUN npm install

# Copy the rest of your backend code
COPY . .

# Expose backend port
EXPOSE 4000

# Default command (overridden by docker-compose in dev)
CMD ["npm", "run", "dev"]
