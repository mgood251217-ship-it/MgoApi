module.exports = {
    tutorials: {
        method: 'GET',
        middlewares: [],
        handler: require('../controllers/TutorialController').tutorials,
    },
};
